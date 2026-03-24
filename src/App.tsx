import React, { useState, useEffect, useRef } from 'react';
import { 
  Upload, 
  File, 
  Trash2, 
  Download, 
  RefreshCw, 
  HardDrive, 
  AlertCircle,
  CheckCircle2,
  X,
  Folder,
  FolderPlus,
  ChevronRight,
  Move,
  ArrowLeft,
  Plus,
  Copy,
  Edit2,
  Search,
  ArrowUp,
  ArrowDown,
  ChevronUp,
  ChevronDown,
  GripVertical
} from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

interface B2File {
  Key: string;
  LastModified: string;
  Size: number;
  ETag: string;
  IsFolder: boolean;
}

export default function App() {
  const [files, setFiles] = useState<B2File[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [config, setConfig] = useState<{ bucketName: string, quotaGb: number, endpoint: string } | null>(null);
  const [currentPath, setCurrentPath] = useState("");
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [movingFile, setMovingFile] = useState<B2File | null>(null);
  const [destinationPath, setDestinationPath] = useState("");
  const [renamingFile, setRenamingFile] = useState<B2File | null>(null);
  const [newName, setNewName] = useState("");
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [isBulkMoving, setIsBulkMoving] = useState(false);
  const [bulkDestinationPath, setBulkDestinationPath] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortConfig, setSortConfig] = useState<{ key: 'name' | 'size' | 'date', direction: 'asc' | 'desc' }>({ key: 'name', direction: 'asc' });
  const [columnWidths, setColumnWidths] = useState({ name: 400, size: 120, date: 150 });
  const [deleteConfirmation, setDeleteConfirmation] = useState<{ key?: string, keys?: string[] } | null>(null);
  
  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchConfig = async () => {
    try {
      const response = await fetch('/api/config');
      const data = await response.json();
      setConfig(data);
    } catch (err) {
      console.error('Failed to fetch config');
    }
  };

  const fetchFiles = async () => {
    if (config && !config.isConfigured) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/files?prefix=${encodeURIComponent(currentPath)}`);
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to fetch files');
      }
      setFiles(data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchConfig();
  }, []);

  useEffect(() => {
    fetchFiles();
    setSelectedKeys([]); // Clear selection when path changes
  }, [currentPath]);

  const totalSize = files.reduce((acc, file) => acc + (file.Size || 0), 0);
  const quotaBytes = (config?.quotaGb || 10) * 1024 * 1024 * 1024;
  const availableBytes = Math.max(0, quotaBytes - totalSize);
  const usagePercent = Math.min(100, (totalSize / quotaBytes) * 100);

  const uploadFile = async (file: File) => {
    setUploading(true);
    setUploadProgress(0);
    setError(null);
    
    const formData = new FormData();
    formData.append('file', file);
    formData.append('prefix', currentPath);

    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/upload');

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          const percent = Math.round((event.loaded / event.total) * 100);
          setUploadProgress(percent);
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          setSuccess(`Successfully uploaded ${file.name}`);
          fetchFiles();
          resolve(xhr.response);
        } else {
          reject(new Error('Upload failed'));
        }
      };

      xhr.onerror = () => reject(new Error('Network error'));
      
      xhr.onabort = () => reject(new Error('Upload aborted'));

      xhr.send(formData);
    }).finally(() => {
      setUploading(false);
      setUploadProgress(0);
      setTimeout(() => setSuccess(null), 3000);
    });
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await uploadFile(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleCreateFolder = async () => {
    if (!newFolderName) return;
    try {
      const response = await fetch('/api/folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newFolderName, prefix: currentPath }),
      });
      if (!response.ok) throw new Error('Failed to create folder');
      setSuccess(`Created folder ${newFolderName}`);
      setIsCreatingFolder(false);
      setNewFolderName("");
      fetchFiles();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setTimeout(() => setSuccess(null), 3000);
    }
  };

  const handleMoveFile = async () => {
    if (!movingFile || destinationPath === undefined) return;
    
    // Construct new key
    const fileName = movingFile.Key.split('/').filter(Boolean).pop();
    const newKey = (destinationPath ? (destinationPath.endsWith('/') ? destinationPath : destinationPath + '/') : '') + fileName;

    try {
      const response = await fetch('/api/move', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceKey: movingFile.Key, destinationKey: newKey }),
      });
      if (!response.ok) throw new Error('Failed to move file');
      setSuccess(`Moved ${fileName} to ${destinationPath || 'root'}`);
      setMovingFile(null);
      setDestinationPath("");
      fetchFiles();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setTimeout(() => setSuccess(null), 3000);
    }
  };

  const handleRename = async () => {
    if (!renamingFile || !newName) return;
    try {
      const response = await fetch('/api/rename', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceKey: renamingFile.Key, newName }),
      });
      if (!response.ok) throw new Error('Failed to rename');
      setSuccess(`Renamed to ${newName}`);
      setRenamingFile(null);
      setNewName("");
      fetchFiles();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setTimeout(() => setSuccess(null), 3000);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await uploadFile(file);
    }
  };

  const handleCopyLink = async (key: string) => {
    try {
      const response = await fetch(`/api/download/${encodeURIComponent(key)}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to get download URL');
      
      await navigator.clipboard.writeText(data.url);
      setSuccess('Download link copied to clipboard!');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setTimeout(() => setSuccess(null), 3000);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedKeys.length === 0) return;
    setDeleteConfirmation({ keys: selectedKeys });
  };

  const executeBulkDelete = async () => {
    if (!deleteConfirmation?.keys) return;
    const keysToDelete = deleteConfirmation.keys;
    setDeleteConfirmation(null);

    try {
      const response = await fetch('/api/files/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keys: keysToDelete }),
      });
      if (!response.ok) throw new Error('Bulk delete failed');
      setSuccess(`Successfully deleted ${keysToDelete.length} items`);
      setSelectedKeys([]);
      fetchFiles();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setTimeout(() => setSuccess(null), 3000);
    }
  };

  const handleBulkMove = async () => {
    if (selectedKeys.length === 0 || bulkDestinationPath === undefined) return;

    try {
      const response = await fetch('/api/files/bulk-move', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          keys: selectedKeys, 
          destinationPrefix: bulkDestinationPath 
        }),
      });
      if (!response.ok) throw new Error('Bulk move failed');
      setSuccess(`Successfully moved ${selectedKeys.length} items`);
      setSelectedKeys([]);
      setIsBulkMoving(false);
      setBulkDestinationPath("");
      fetchFiles();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setTimeout(() => setSuccess(null), 3000);
    }
  };

  const downloadAsZip = async (keys: string[], filename: string = 'files.zip') => {
    if (keys.length === 0) return;

    try {
      const response = await fetch('/api/files/zip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keys }),
      });
      if (!response.ok) throw new Error('ZIP generation failed');
      
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      
      setSuccess('ZIP download started');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setTimeout(() => setSuccess(null), 3000);
    }
  };

  const handleBulkZip = async () => {
    await downloadAsZip(selectedKeys, 'selected_files.zip');
  };

  const toggleSelectAll = () => {
    if (selectedKeys.length === filteredAndSortedFiles.length && filteredAndSortedFiles.length > 0) {
      setSelectedKeys([]);
    } else {
      setSelectedKeys(filteredAndSortedFiles.map(f => f.Key));
    }
  };

  const toggleSelect = (key: string) => {
    setSelectedKeys(prev => 
      prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]
    );
  };

  const filteredAndSortedFiles = React.useMemo(() => {
    let result = [...files];

    // Search
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      result = result.filter(f => f.Key.toLowerCase().includes(q));
    }

    // Sort
    result.sort((a, b) => {
      // Folders always come first
      if (a.IsFolder && !b.IsFolder) return -1;
      if (!a.IsFolder && b.IsFolder) return 1;

      let valA: any, valB: any;
      if (sortConfig.key === 'name') {
        valA = a.Key.toLowerCase();
        valB = b.Key.toLowerCase();
      } else if (sortConfig.key === 'size') {
        valA = a.Size || 0;
        valB = b.Size || 0;
      } else if (sortConfig.key === 'date') {
        valA = new Date(a.LastModified).getTime();
        valB = new Date(b.LastModified).getTime();
      }

      if (valA < valB) return sortConfig.direction === 'asc' ? -1 : 1;
      if (valA > valB) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });

    return result;
  }, [files, searchQuery, sortConfig]);

  const handleSort = (key: 'name' | 'size' | 'date') => {
    setSortConfig(prev => ({
      key,
      direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc'
    }));
  };

  const handleResize = (column: keyof typeof columnWidths, e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.pageX;
    const startWidth = columnWidths[column];

    const onMouseMove = (moveEvent: MouseEvent) => {
      const newWidth = Math.max(100, startWidth + (moveEvent.pageX - startX));
      setColumnWidths(prev => ({ ...prev, [column]: newWidth }));
    };

    const onMouseUp = () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  };

  const handleDelete = async (key: string) => {
    setDeleteConfirmation({ key });
  };

  const executeDelete = async () => {
    if (!deleteConfirmation?.key) return;
    const keyToDelete = deleteConfirmation.key;
    setDeleteConfirmation(null);

    try {
      const response = await fetch(`/api/files/${encodeURIComponent(keyToDelete)}`, {
        method: 'DELETE',
      });
      if (!response.ok) throw new Error('Delete failed');
      setSuccess(`Deleted ${keyToDelete}`);
      fetchFiles();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setTimeout(() => setSuccess(null), 3000);
    }
  };

  const handleDownload = async (key: string) => {
    try {
      const response = await fetch(`/api/download/${encodeURIComponent(key)}`);
      if (!response.ok) throw new Error('Failed to get download link');
      const { url } = await response.json();
      
      // Use a hidden anchor to trigger download instead of window.open
      // This is more reliable and avoids popup blockers
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.download = key.split('/').pop() || 'file';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const formatSize = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  return (
    <div 
      className="min-h-screen bg-[#F8F9FA] text-[#212529] font-sans"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {isDragging && (
        <div className="fixed inset-0 bg-orange-500/10 border-4 border-dashed border-orange-500 z-[100] flex items-center justify-center pointer-events-none animate-in fade-in duration-200">
          <div className="bg-white p-8 rounded-3xl shadow-2xl flex flex-col items-center gap-4">
            <div className="bg-orange-100 p-4 rounded-full text-orange-500">
              <Upload className="w-12 h-12 animate-bounce" />
            </div>
            <p className="text-2xl font-bold text-gray-800">Drop to upload to {currentPath || 'Root'}</p>
          </div>
        </div>
      )}
      {/* Header */}
      <header className="bg-white border-b border-gray-200 sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 h-auto min-h-[4rem] py-3 flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center justify-between w-full md:w-auto gap-3">
            <div className="flex items-center gap-3">
              <div className="bg-orange-500 p-2 rounded-lg shrink-0">
                <HardDrive className="text-white w-5 h-5 md:w-6 md:h-6" />
              </div>
              <div>
                <h1 className="font-bold text-lg md:text-xl tracking-tight leading-tight">YeetFile B2</h1>
                <p className="text-[10px] md:text-xs text-gray-500 font-medium uppercase tracking-wider">yeetfile-storage</p>
              </div>
            </div>
            
            <div className="flex md:hidden items-center gap-2">
              <button 
                onClick={fetchFiles}
                className="p-2 hover:bg-gray-100 rounded-full transition-colors text-gray-600"
                title="Refresh"
              >
                <RefreshCw className={cn("w-5 h-5", loading && "animate-spin")} />
              </button>
              <button 
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="bg-orange-500 hover:bg-orange-600 text-white p-2 rounded-lg transition-all shadow-sm disabled:opacity-50"
              >
                {uploading ? <RefreshCw className="w-5 h-5 animate-spin" /> : <Plus className="w-5 h-5" />}
              </button>
            </div>
          </div>
          
          <div className="flex flex-col md:flex-row items-center gap-3 md:gap-6 w-full md:w-auto">
            <div className="relative group w-full md:w-64">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-orange-500 transition-colors" />
              <input 
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search files..."
                className="pl-10 pr-4 py-2 bg-gray-50 border border-gray-100 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 transition-all w-full"
              />
            </div>
            <div className="hidden md:block h-8 w-px bg-gray-100" />
            <div className="flex items-center justify-between md:justify-start w-full md:w-auto gap-2 md:gap-3">
              <div className="flex items-center gap-1 md:gap-2">
                <button 
                  onClick={() => {
                    if (currentPath) {
                      const parts = currentPath.split('/').filter(Boolean);
                      parts.pop();
                      setCurrentPath(parts.length > 0 ? parts.join('/') + '/' : "");
                    }
                  }}
                  disabled={!currentPath}
                  className="p-2 hover:bg-gray-100 rounded-full transition-colors text-gray-600 disabled:opacity-30"
                  title="Go Back"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <button 
                  onClick={fetchFiles}
                  className="hidden md:block p-2 hover:bg-gray-100 rounded-full transition-colors text-gray-600"
                  title="Refresh"
                >
                  <RefreshCw className={cn("w-5 h-5", loading && "animate-spin")} />
                </button>
                <button 
                  onClick={() => setIsCreatingFolder(true)}
                  className="p-2 hover:bg-gray-100 rounded-full transition-colors text-gray-600"
                  title="New Folder"
                >
                  <FolderPlus className="w-5 h-5" />
                </button>
              </div>
              <input 
                type="file" 
                ref={fileInputRef} 
                onChange={handleUpload} 
                className="hidden" 
              />
              <button 
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="hidden md:flex bg-orange-500 hover:bg-orange-600 text-white px-4 py-2 rounded-lg font-semibold items-center gap-2 transition-all shadow-sm disabled:opacity-50 whitespace-nowrap"
              >
                {uploading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                Upload File
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-8">
        {/* Config Warning */}
        {config && !config.isConfigured && (
          <div className="bg-amber-50 border border-amber-200 text-amber-800 px-6 py-4 rounded-xl mb-8 flex items-start gap-4 shadow-sm">
            <AlertCircle className="w-6 h-6 shrink-0 mt-0.5 text-amber-500" />
            <div>
              <h3 className="font-bold text-lg mb-1">Storage Not Configured</h3>
              <p className="text-sm opacity-90">
                Please set your Backblaze B2 credentials in the <strong>Secrets</strong> menu to start using the file manager.
                Required secrets: <code className="bg-amber-100 px-1 rounded">YEETFILE_S3_ACCESS_KEY_ID</code> and <code className="bg-amber-100 px-1 rounded">YEETFILE_S3_SECRET_KEY</code>.
              </p>
            </div>
          </div>
        )}

        {/* Breadcrumbs / Path Bar */}
        <div className="flex items-center gap-2 mb-4 bg-white px-4 py-2 rounded-lg border border-gray-100 shadow-sm text-sm overflow-x-auto whitespace-nowrap no-scrollbar">
          <div className="flex items-center gap-2 text-gray-400">
            <Folder className="w-4 h-4" />
            <span className="text-[10px] font-bold uppercase tracking-widest">Path</span>
          </div>
          <div className="h-4 w-px bg-gray-200 mx-2" />
          <button 
            onClick={() => setCurrentPath("")}
            className={cn("px-2 py-1 rounded-md transition-colors", !currentPath ? "bg-orange-500 text-white font-bold" : "text-gray-500 hover:bg-gray-100")}
          >
            Root
          </button>
          {currentPath.split('/').filter(Boolean).map((part, i, arr) => (
            <React.Fragment key={i}>
              <ChevronRight className="w-3 h-3 text-gray-300" />
              <button 
                onClick={() => setCurrentPath(arr.slice(0, i + 1).join('/') + '/')}
                className={cn("px-2 py-1 rounded-md transition-colors", i === arr.length - 1 ? "bg-orange-500 text-white font-bold" : "text-gray-500 hover:bg-gray-100")}
                dir="auto"
              >
                {part}
              </button>
            </React.Fragment>
          ))}
        </div>

        {/* Delete Confirmation Modal */}
        {deleteConfirmation && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[60] p-4">
            <div className="bg-white rounded-2xl p-6 w-full max-w-md shadow-2xl animate-in fade-in zoom-in-95 duration-200">
              <div className="flex items-center gap-3 text-red-500 mb-4">
                <AlertCircle className="w-6 h-6" />
                <h3 className="text-xl font-bold">Confirm Delete</h3>
              </div>
              <p className="text-gray-600 mb-6">
                {deleteConfirmation.keys 
                  ? `Are you sure you want to delete ${deleteConfirmation.keys.length} items? This action cannot be undone.`
                  : `Are you sure you want to delete "${deleteConfirmation.key}"? This action cannot be undone.`
                }
              </p>
              <div className="flex justify-end gap-3">
                <button 
                  onClick={() => setDeleteConfirmation(null)}
                  className="px-4 py-2 text-gray-500 font-medium hover:bg-gray-100 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button 
                  onClick={deleteConfirmation.keys ? executeBulkDelete : executeDelete}
                  className="px-4 py-2 bg-red-500 text-white font-bold rounded-lg hover:bg-red-600 transition-colors"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Create Folder Modal */}
        {isCreatingFolder && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl p-6 w-full max-w-md shadow-2xl animate-in fade-in zoom-in-95 duration-200">
              <h3 className="text-xl font-bold mb-4">Create New Folder</h3>
              <input 
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="Folder name"
                className="w-full px-4 py-2 border border-gray-200 rounded-lg mb-6 focus:outline-none focus:ring-2 focus:ring-orange-500"
                autoFocus
                dir="auto"
              />
              <div className="flex justify-end gap-3">
                <button 
                  onClick={() => setIsCreatingFolder(false)}
                  className="px-4 py-2 text-gray-500 font-medium hover:bg-gray-100 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button 
                  onClick={handleCreateFolder}
                  className="px-4 py-2 bg-orange-500 text-white font-bold rounded-lg hover:bg-orange-600 transition-colors"
                >
                  Create Folder
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Move File Modal */}
        {movingFile && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl p-6 w-full max-w-md shadow-2xl animate-in fade-in zoom-in-95 duration-200">
              <h3 className="text-xl font-bold mb-4">Move File</h3>
              <p className="text-sm text-gray-500 mb-4">
                Moving <span className="font-bold text-gray-700">{movingFile.Key.split('/').pop()}</span>
              </p>
              <div className="mb-6">
                <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Destination Path</label>
                <input 
                  type="text"
                  value={destinationPath}
                  onChange={(e) => setDestinationPath(e.target.value)}
                  placeholder="e.g. documents/work/ (leave empty for root)"
                  className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500 font-mono text-sm"
                  dir="auto"
                />
                <p className="text-[10px] text-gray-400 mt-2 italic">Note: Paths must end with / for folders</p>
              </div>
              <div className="flex justify-end gap-3">
                <button 
                  onClick={() => setMovingFile(null)}
                  className="px-4 py-2 text-gray-500 font-medium hover:bg-gray-100 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button 
                  onClick={handleMoveFile}
                  className="px-4 py-2 bg-orange-500 text-white font-bold rounded-lg hover:bg-orange-600 transition-colors"
                >
                  Move
                </button>
              </div>
            </div>
          </div>
        )}
        {/* Rename Modal */}
        {renamingFile && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl p-6 w-full max-w-md shadow-2xl animate-in fade-in zoom-in-95 duration-200">
              <h3 className="text-xl font-bold mb-4">Rename {renamingFile.IsFolder ? 'Folder' : 'File'}</h3>
              <input 
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="New name"
                className="w-full px-4 py-2 border border-gray-200 rounded-lg mb-6 focus:outline-none focus:ring-2 focus:ring-orange-500"
                autoFocus
                dir="auto"
              />
              <div className="flex justify-end gap-3">
                <button 
                  onClick={() => setRenamingFile(null)}
                  className="px-4 py-2 text-gray-500 font-medium hover:bg-gray-100 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button 
                  onClick={handleRename}
                  className="px-4 py-2 bg-orange-500 text-white font-bold rounded-lg hover:bg-orange-600 transition-colors"
                >
                  Rename
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Bulk Move Modal */}
        {isBulkMoving && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl p-6 w-full max-w-md shadow-2xl animate-in fade-in zoom-in-95 duration-200">
              <h3 className="text-xl font-bold mb-4">Move {selectedKeys.length} Items</h3>
              <div className="mb-6">
                <label className="block text-xs font-bold text-gray-400 uppercase mb-2">Destination Path</label>
                <input 
                  type="text"
                  value={bulkDestinationPath}
                  onChange={(e) => setBulkDestinationPath(e.target.value)}
                  placeholder="e.g. documents/work/ (leave empty for root)"
                  className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500 font-mono text-sm"
                  dir="auto"
                />
                <p className="text-[10px] text-gray-400 mt-2 italic">Note: Paths must end with / for folders</p>
              </div>
              <div className="flex justify-end gap-3">
                <button 
                  onClick={() => setIsBulkMoving(false)}
                  className="px-4 py-2 text-gray-500 font-medium hover:bg-gray-100 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button 
                  onClick={handleBulkMove}
                  className="px-4 py-2 bg-orange-500 text-white font-bold rounded-lg hover:bg-orange-600 transition-colors"
                >
                  Move Items
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Bulk Action Bar */}
        {selectedKeys.length > 0 && (
          <div className="fixed bottom-4 md:bottom-8 left-4 right-4 md:left-1/2 md:-translate-x-1/2 bg-gray-900 text-white px-4 md:px-6 py-3 md:py-4 rounded-xl md:rounded-2xl shadow-2xl flex flex-col md:flex-row items-center gap-3 md:gap-6 z-40 animate-in slide-in-from-bottom-8 duration-300">
            <div className="flex items-center justify-between w-full md:w-auto md:border-r md:border-gray-700 md:pr-6">
              <div className="flex items-center gap-2">
                <span className="bg-orange-500 text-white text-xs font-bold px-2 py-1 rounded-full">
                  {selectedKeys.length}
                </span>
                <span className="text-sm font-medium">Selected</span>
              </div>
              <button 
                onClick={() => setSelectedKeys([])}
                className="md:hidden text-xs text-gray-400 hover:text-white transition-colors"
              >
                Deselect All
              </button>
            </div>
            <div className="flex items-center justify-around w-full md:w-auto gap-4 md:gap-6">
              <button 
                onClick={handleBulkZip}
                className="flex flex-col md:flex-row items-center gap-1 md:gap-2 text-[10px] md:text-sm font-medium hover:text-orange-400 transition-colors"
              >
                <Download className="w-4 h-4" />
                <span className="hidden md:inline">Download ZIP</span>
                <span className="md:hidden">ZIP</span>
              </button>
              <button 
                onClick={() => setIsBulkMoving(true)}
                className="flex flex-col md:flex-row items-center gap-1 md:gap-2 text-[10px] md:text-sm font-medium hover:text-orange-400 transition-colors"
              >
                <Move className="w-4 h-4" />
                <span>Move</span>
              </button>
              <button 
                onClick={handleBulkDelete}
                className="flex flex-col md:flex-row items-center gap-1 md:gap-2 text-[10px] md:text-sm font-medium hover:text-red-400 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete</span>
              </button>
              <button 
                onClick={() => setSelectedKeys([])}
                className="hidden md:block ml-4 text-xs text-gray-400 hover:text-white transition-colors"
              >
                Deselect All
              </button>
            </div>
          </div>
        )}

        {/* Notifications */}
        <div className="fixed bottom-4 right-4 md:bottom-8 md:right-8 flex flex-col gap-3 z-50 max-w-[calc(100vw-2rem)]">
          {uploading && (
            <div className="bg-white border border-gray-100 px-4 py-3 rounded-xl shadow-lg flex flex-col gap-2 min-w-[240px] animate-in fade-in slide-in-from-bottom-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <RefreshCw className="w-4 h-4 text-orange-500 animate-spin" />
                  <span className="text-sm font-bold text-gray-700">Uploading...</span>
                </div>
                <span className="text-xs font-bold text-orange-500">{uploadProgress}%</span>
              </div>
              <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                <div 
                  className="h-full bg-orange-500 transition-all duration-300 ease-out"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl shadow-lg flex items-center gap-3 animate-in fade-in slide-in-from-bottom-4">
              <AlertCircle className="w-5 h-5" />
              <span className="font-medium">{error}</span>
              <button onClick={() => setError(null)} className="ml-2 hover:bg-red-100 p-1 rounded-full">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {success && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-4 py-3 rounded-xl shadow-lg flex items-center gap-3 animate-in fade-in slide-in-from-bottom-4">
              <CheckCircle2 className="w-5 h-5" />
              <span className="font-medium">{success}</span>
            </div>
          )}
        </div>

        {/* Stats Row */}
        <div className="flex flex-col sm:flex-row items-center gap-4 mb-6 bg-white p-4 rounded-xl border border-gray-100 shadow-sm">
          <div className="flex items-center gap-3 px-4 py-2 bg-gray-50 rounded-lg w-full sm:w-auto">
            <div className="p-2 bg-orange-100 text-orange-600 rounded-md">
              <File className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Total Files</p>
              <p className="text-lg font-bold leading-none">{files.length}</p>
            </div>
          </div>

          <div className="flex-1 w-full sm:w-auto px-4 py-2 bg-gray-50 rounded-lg">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-blue-100 text-blue-600 rounded-md">
                  <HardDrive className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Used Storage</p>
                  <p className="text-lg font-bold leading-none">
                    {formatSize(totalSize)} <span className="text-xs font-normal text-gray-400">of {config?.quotaGb || 10} GB</span>
                  </p>
                </div>
              </div>
              <span className={cn(
                "text-xs font-bold px-2 py-0.5 rounded-full",
                usagePercent > 90 ? "bg-red-100 text-red-600" : usagePercent > 70 ? "bg-orange-100 text-orange-600" : "bg-blue-100 text-blue-600"
              )}>
                {usagePercent.toFixed(1)}%
              </span>
            </div>
            <div className="h-1.5 bg-gray-200 rounded-full overflow-hidden">
              <div 
                className={cn(
                  "h-full transition-all duration-500 ease-out rounded-full",
                  usagePercent > 90 ? "bg-red-500" : usagePercent > 70 ? "bg-orange-500" : "bg-blue-500"
                )}
                style={{ width: `${usagePercent}%` }}
              />
            </div>
          </div>
        </div>

        {/* File List */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="px-6 py-3 border-b border-gray-100 bg-gray-50/50 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-1 h-4 bg-orange-500 rounded-full" />
              <h2 className="font-bold text-gray-700 text-sm uppercase tracking-wider">Files</h2>
            </div>
            <span className="text-[10px] font-bold text-gray-400 bg-gray-100 px-2 py-0.5 rounded-full">
              {filteredAndSortedFiles.length} Items
            </span>
          </div>
          
          {loading && files.length === 0 ? (
            <div className="p-12 flex flex-col items-center justify-center text-gray-400">
              <RefreshCw className="w-8 h-8 animate-spin mb-4" />
              <p>Loading your files...</p>
            </div>
          ) : files.length === 0 ? (
            <div className="p-12 flex flex-col items-center justify-center text-gray-400">
              <File className="w-12 h-12 mb-4 opacity-20" />
              <p className="text-lg font-medium">No files found</p>
              <p className="text-sm">Upload something to get started</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse table-fixed">
                <thead>
                  <tr className="text-xs font-bold text-gray-400 uppercase tracking-wider border-b border-gray-100 select-none">
                    <th className="px-4 md:px-6 py-4 relative group" style={{ width: columnWidths.name }}>
                      <div className="flex items-center gap-3">
                        <input 
                          type="checkbox"
                          checked={filteredAndSortedFiles.length > 0 && selectedKeys.length === filteredAndSortedFiles.length}
                          onChange={toggleSelectAll}
                          className="w-4 h-4 rounded border-gray-300 text-orange-500 focus:ring-orange-500 cursor-pointer"
                        />
                        <button 
                          onClick={() => handleSort('name')}
                          className="flex items-center gap-1 hover:text-gray-600 transition-colors"
                        >
                          Name
                          {sortConfig.key === 'name' && (
                            sortConfig.direction === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                      <div 
                        onMouseDown={(e) => handleResize('name', e)}
                        className="absolute right-0 top-0 bottom-0 w-2 cursor-col-resize hover:bg-orange-500/30 transition-colors z-10"
                      />
                    </th>
                    <th className="hidden md:table-cell px-6 py-4 relative group" style={{ width: columnWidths.size }}>
                      <button 
                        onClick={() => handleSort('size')}
                        className="flex items-center gap-1 hover:text-gray-600 transition-colors"
                      >
                        Size
                        {sortConfig.key === 'size' && (
                          sortConfig.direction === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />
                        )}
                      </button>
                      <div 
                        onMouseDown={(e) => handleResize('size', e)}
                        className="absolute right-0 top-0 bottom-0 w-2 cursor-col-resize hover:bg-orange-500/30 transition-colors z-10"
                      />
                    </th>
                    <th className="hidden sm:table-cell px-6 py-4 relative group" style={{ width: columnWidths.date }}>
                      <button 
                        onClick={() => handleSort('date')}
                        className="flex items-center gap-1 hover:text-gray-600 transition-colors"
                      >
                        Modified
                        {sortConfig.key === 'date' && (
                          sortConfig.direction === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />
                        )}
                      </button>
                      <div 
                        onMouseDown={(e) => handleResize('date', e)}
                        className="absolute right-0 top-0 bottom-0 w-2 cursor-col-resize hover:bg-orange-500/30 transition-colors z-10"
                      />
                    </th>
                    <th className="px-4 md:px-6 py-4 text-right w-48">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {filteredAndSortedFiles.map((file) => (
                    <tr 
                      key={file.Key} 
                      className={cn(
                        "hover:bg-gray-50 transition-colors group",
                        file.IsFolder && "cursor-pointer",
                        selectedKeys.includes(file.Key) && "bg-orange-50/50"
                      )}
                      onClick={() => {
                        if (file.IsFolder) {
                          setCurrentPath(file.Key);
                        }
                      }}
                    >
                      <td className="px-4 md:px-6 py-4 min-w-0">
                        <div className="flex items-center gap-2 md:gap-3 min-w-0">
                          <input 
                            type="checkbox"
                            checked={selectedKeys.includes(file.Key)}
                            onChange={(e) => {
                              e.stopPropagation();
                              toggleSelect(file.Key);
                            }}
                            onClick={(e) => e.stopPropagation()}
                            className="w-4 h-4 rounded border-gray-300 text-orange-500 focus:ring-orange-500 cursor-pointer shrink-0"
                          />
                          <div className={cn(
                            "p-2 rounded-lg shrink-0",
                            file.IsFolder ? "bg-orange-50 text-orange-500" : "bg-blue-50 text-blue-500"
                          )}>
                            {file.IsFolder ? <Folder className="w-4 h-4" /> : <File className="w-4 h-4" />}
                          </div>
                          <span 
                            className="font-medium text-gray-700 truncate text-sm md:text-base" 
                            title={file.Key}
                            dir="auto"
                          >
                            {file.Key.replace(currentPath, "").replace("/", "")}
                          </span>
                        </div>
                      </td>
                      <td className="hidden md:table-cell px-6 py-4 text-sm text-gray-500 whitespace-nowrap">
                        {file.IsFolder ? '--' : formatSize(file.Size)}
                      </td>
                      <td className="hidden sm:table-cell px-6 py-4 text-sm text-gray-500 whitespace-nowrap">
                        {new Date(file.LastModified).toLocaleDateString()}
                      </td>
                      <td className="px-4 md:px-6 py-4 text-right w-fit">
                        <div className="flex items-center justify-end gap-1 md:gap-2 md:opacity-0 md:group-hover:opacity-100 transition-opacity">
                          <button 
                            onClick={(e) => {
                              e.stopPropagation();
                              setRenamingFile(file);
                              setNewName(file.Key.split('/').filter(Boolean).pop() || "");
                            }}
                            className="p-1.5 md:p-2 hover:bg-gray-100 text-gray-600 rounded-lg transition-colors"
                            title="Rename"
                          >
                            <Edit2 className="w-3.5 h-3.5 md:w-4 md:h-4" />
                          </button>
                          {file.IsFolder ? (
                            <button 
                              onClick={(e) => {
                                e.stopPropagation();
                                const folderName = file.Key.split('/').filter(Boolean).pop() || "folder";
                                downloadAsZip([file.Key], `${folderName}.zip`);
                              }}
                              className="p-1.5 md:p-2 hover:bg-orange-50 text-orange-600 rounded-lg transition-colors"
                              title="Download as ZIP"
                            >
                              <Download className="w-3.5 h-3.5 md:w-4 md:h-4" />
                            </button>
                          ) : (
                            <>
                              <button 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleCopyLink(file.Key);
                                }}
                                className="p-1.5 md:p-2 hover:bg-emerald-50 text-emerald-600 rounded-lg transition-colors"
                                title="Copy Download Link"
                              >
                                <Copy className="w-3.5 h-3.5 md:w-4 md:h-4" />
                              </button>
                              <button 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDownload(file.Key);
                                }}
                                className="p-1.5 md:p-2 hover:bg-blue-50 text-blue-600 rounded-lg transition-colors"
                                title="Download"
                              >
                                <Download className="w-3.5 h-3.5 md:w-4 md:h-4" />
                              </button>
                              <button 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setMovingFile(file);
                                }}
                                className="p-1.5 md:p-2 hover:bg-orange-50 text-orange-600 rounded-lg transition-colors"
                                title="Move"
                              >
                                <Move className="w-3.5 h-3.5 md:w-4 md:h-4" />
                              </button>
                            </>
                          )}
                          <button 
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDelete(file.Key);
                            }}
                            className="p-1.5 md:p-2 hover:bg-red-50 text-red-600 rounded-lg transition-colors"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5 md:w-4 md:h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>

      {/* Footer */}
      <footer className="max-w-6xl mx-auto px-4 py-12 text-center text-gray-400 text-sm">
        <p>Connected to Backblaze B2 • s3.us-east-005.backblazeb2.com</p>
      </footer>
    </div>
  );
}
