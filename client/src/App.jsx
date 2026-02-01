import React, { useState, useCallback, useRef, useEffect } from 'react';
import {
    Typography, Box, TextField, Button,
    IconButton, Alert, CircularProgress,
    Dialog, Tooltip, Divider, Menu, MenuItem, ListItemIcon, ListItemText,
    createTheme, ThemeProvider, CssBaseline
} from '@mui/material';
import {
    CloudUpload, Send, Download, DeleteOutline,
    Close, RotateRight, Add, ContentCopy,
    Settings, ZoomIn, ZoomOut, Cancel,
    NavigateBefore, NavigateNext, InsertDriveFile,
    Undo, Redo, Image, TextFields, AutoAwesome
} from '@mui/icons-material';
import axios from 'axios';
import * as pdfjsLib from 'pdfjs-dist';

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

// Professional theme
const theme = createTheme({
    palette: {
        mode: 'light',
        primary: { main: '#5046e5', light: '#7c74ff', dark: '#3730a3' },
        background: { default: '#f8fafc', paper: '#ffffff' },
        grey: { 100: '#f1f5f9', 200: '#e2e8f0', 400: '#94a3b8', 600: '#475569' }
    },
    typography: {
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        button: { fontWeight: 500 }
    },
    shape: { borderRadius: 8 },
    components: {
        MuiButton: {
            styleOverrides: {
                root: { textTransform: 'none', fontWeight: 500, boxShadow: 'none' },
                contained: { '&:hover': { boxShadow: '0 2px 8px rgba(80, 70, 229, 0.25)' } }
            }
        },
        MuiIconButton: {
            styleOverrides: {
                root: { '&:hover': { backgroundColor: 'rgba(80, 70, 229, 0.08)' } }
            }
        }
    }
});

function App() {
    const [files, setFiles] = useState([]);
    const [pages, setPages] = useState([]);
    const [loadingPages, setLoadingPages] = useState(false);
    const [currentPage, setCurrentPage] = useState(0);
    const [zoom, setZoom] = useState(70);
    const [apiKey, setApiKey] = useState(() => localStorage.getItem('promptdf_apikey') || '');
    const [command, setCommand] = useState('');
    const [showCommandPanel, setShowCommandPanel] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [downloadUrl, setDownloadUrl] = useState(null);
    const [downloadFilename, setDownloadFilename] = useState('result.pdf');
    const [dragIndex, setDragIndex] = useState(null);
    const [sidebarWidth, setSidebarWidth] = useState(180);
    const [isResizing, setIsResizing] = useState(false);
    const [showConfirmClear, setShowConfirmClear] = useState(false);
    const historyRef = useRef([]);
    const historyIndexRef = useRef(-1);
    const [canUndo, setCanUndo] = useState(false);
    const [canRedo, setCanRedo] = useState(false);
    const fileInputRef = useRef(null);
    const addPageInputRef = useRef(null);
    const [addMenuAnchor, setAddMenuAnchor] = useState(null);
    const [addMenuIndex, setAddMenuIndex] = useState(null);
    const [showIntro, setShowIntro] = useState(() => !localStorage.getItem('promptdf_intro_seen'));

    // Save to history when pages change (for undo/redo)
    const saveToHistory = (newPages) => {
        // Truncate history after current index
        historyRef.current = historyRef.current.slice(0, historyIndexRef.current + 1);
        historyRef.current.push(JSON.parse(JSON.stringify(newPages)));
        if (historyRef.current.length > 50) historyRef.current.shift();
        historyIndexRef.current = historyRef.current.length - 1;
        setCanUndo(historyIndexRef.current > 0);
        setCanRedo(false);
    };

    const undo = () => {
        if (historyIndexRef.current > 0) {
            historyIndexRef.current--;
            setPages(JSON.parse(JSON.stringify(historyRef.current[historyIndexRef.current])));
            setCanUndo(historyIndexRef.current > 0);
            setCanRedo(true);
        }
    };

    const redo = () => {
        if (historyIndexRef.current < historyRef.current.length - 1) {
            historyIndexRef.current++;
            setPages(JSON.parse(JSON.stringify(historyRef.current[historyIndexRef.current])));
            setCanUndo(true);
            setCanRedo(historyIndexRef.current < historyRef.current.length - 1);
        }
    };

    // Sidebar resize handlers
    const handleMouseDown = (e) => {
        e.preventDefault();
        setIsResizing(true);
    };

    useEffect(() => {
        const handleMouseMove = (e) => {
            if (!isResizing) return;
            const newWidth = Math.min(Math.max(e.clientX, 120), 400);
            setSidebarWidth(newWidth);
        };

        const handleMouseUp = () => {
            setIsResizing(false);
        };

        if (isResizing) {
            document.addEventListener('mousemove', handleMouseMove);
            document.addEventListener('mouseup', handleMouseUp);
        }

        return () => {
            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseup', handleMouseUp);
        };
    }, [isResizing]);

    // Save API key to localStorage when changed
    const handleApiKeyChange = (value) => {
        setApiKey(value);
        localStorage.setItem('promptdf_apikey', value);
    };

    const loadPagesFromFiles = async (fileList) => {
        setLoadingPages(true);
        const newPages = [];
        for (let fileIdx = 0; fileIdx < fileList.length; fileIdx++) {
            const file = fileList[fileIdx];
            try {
                const arrayBuffer = await file.arrayBuffer();
                const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
                for (let pageIdx = 0; pageIdx < pdf.numPages; pageIdx++) {
                    const page = await pdf.getPage(pageIdx + 1);
                    const viewportSmall = page.getViewport({ scale: 0.35 });
                    const canvasSmall = document.createElement('canvas');
                    canvasSmall.height = viewportSmall.height;
                    canvasSmall.width = viewportSmall.width;
                    await page.render({ canvasContext: canvasSmall.getContext('2d'), viewport: viewportSmall }).promise;
                    const viewportLarge = page.getViewport({ scale: 1.8 });
                    const canvasLarge = document.createElement('canvas');
                    canvasLarge.height = viewportLarge.height;
                    canvasLarge.width = viewportLarge.width;
                    await page.render({ canvasContext: canvasLarge.getContext('2d'), viewport: viewportLarge }).promise;
                    newPages.push({
                        id: `${fileIdx}-${pageIdx}-${Date.now()}-${Math.random()}`,
                        fileIndex: fileIdx, pageIndex: pageIdx, rotation: 0,
                        thumbnail: canvasSmall.toDataURL('image/jpeg', 0.7),
                        thumbnailLarge: canvasLarge.toDataURL('image/jpeg', 0.85),
                        fileName: file.name
                    });
                }
                pdf.destroy();
            } catch (err) { console.error(err); }
        }
        setPages(prevPages => {
            const allPages = [...prevPages, ...newPages];
            // Save initial state to history so first operation can be undone
            historyRef.current = [JSON.parse(JSON.stringify(allPages))];
            historyIndexRef.current = 0;
            setCanUndo(false);
            setCanRedo(false);
            if (newPages.length > 0 && prevPages.length === 0) setCurrentPage(0);
            return allPages;
        });
        setLoadingPages(false);
    };

    const handleFileChange = async (e) => {
        const newFiles = Array.from(e.target.files || []);
        if (newFiles.length > 0) {
            setFiles(prev => [...prev, ...newFiles]);
            await loadPagesFromFiles(newFiles);
            setSuccess(''); setError(''); setDownloadUrl(null);
        }
    };

    const handleDrop = useCallback(async (e) => {
        e.preventDefault();
        const dropped = Array.from(e.dataTransfer.files).filter(f => f.type === 'application/pdf');
        if (dropped.length) {
            setFiles(prev => [...prev, ...dropped]);
            await loadPagesFromFiles(dropped);
        }
    }, [pages.length]);

    const rotatePage = (i) => {
        const newPages = pages.map((p, idx) => idx === i ? { ...p, rotation: (p.rotation + 90) % 360 } : p);
        saveToHistory(newPages);
        setPages(newPages);
    };

    const deletePage = (i) => {
        const pageToDelete = pages[i];
        const newPages = pages.filter((_, idx) => idx !== i);

        // Check if we need to remove the file
        if (pageToDelete && pageToDelete.fileName && !pageToDelete.isBlank) {
            const remainingFromFile = newPages.filter(p => p.fileName === pageToDelete.fileName);
            if (remainingFromFile.length === 0) {
                setFiles(prevFiles => prevFiles.filter(f => f.name !== pageToDelete.fileName));
            }
        }

        if (currentPage >= newPages.length) setCurrentPage(Math.max(0, newPages.length - 1));
        saveToHistory(newPages);
        setPages(newPages);
    };

    const deleteFile = (fileName) => {
        const newPages = pages.filter(p => p.fileName !== fileName);
        if (currentPage >= newPages.length) setCurrentPage(Math.max(0, newPages.length - 1));
        saveToHistory(newPages);
        setPages(newPages);
        setFiles(prev => prev.filter(f => f.name !== fileName));
    };

    const duplicatePage = (i) => {
        const newPages = [...pages];
        newPages.splice(i + 1, 0, { ...pages[i], id: `dup-${Date.now()}` });
        saveToHistory(newPages);
        setPages(newPages);
    };

    const addBlankPage = (i) => {
        const newPages = [...pages];
        newPages.splice(i + 1, 0, { id: `blank-${Date.now()}`, rotation: 0, isBlank: true, fileName: 'Blank' });
        saveToHistory(newPages);
        setPages(newPages);
    };

    const addTextPage = (i) => {
        const newPages = [...pages];
        newPages.splice(i + 1, 0, {
            id: `text-${Date.now()}`,
            rotation: 0,
            isTextPage: true,
            textContent: '',
            fileName: 'Text'
        });
        saveToHistory(newPages);
        setPages(newPages);
        setCurrentPage(i + 1);
    };

    const handleAddPageMenu = (event, index) => {
        setAddMenuAnchor(event.currentTarget);
        setAddMenuIndex(index);
    };

    const handleAddPageClose = () => {
        setAddMenuAnchor(null);
        setAddMenuIndex(null);
    };

    const handleAddPageUpload = () => {
        handleAddPageClose();
        addPageInputRef.current?.click();
    };

    const handleAddPageText = () => {
        if (addMenuIndex !== null) {
            addTextPage(addMenuIndex);
        }
        handleAddPageClose();
    };

    const handleAddPageFileChange = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const insertIndex = addMenuIndex !== null ? addMenuIndex : pages.length - 1;

        if (file.type === 'application/pdf') {
            // Handle PDF
            const arrayBuffer = await file.arrayBuffer();
            const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
            const newPages = [...pages];

            for (let pageIdx = 0; pageIdx < pdf.numPages; pageIdx++) {
                const page = await pdf.getPage(pageIdx + 1);
                const viewportSmall = page.getViewport({ scale: 0.35 });
                const canvasSmall = document.createElement('canvas');
                canvasSmall.height = viewportSmall.height;
                canvasSmall.width = viewportSmall.width;
                await page.render({ canvasContext: canvasSmall.getContext('2d'), viewport: viewportSmall }).promise;

                const viewportLarge = page.getViewport({ scale: 1.8 });
                const canvasLarge = document.createElement('canvas');
                canvasLarge.height = viewportLarge.height;
                canvasLarge.width = viewportLarge.width;
                await page.render({ canvasContext: canvasLarge.getContext('2d'), viewport: viewportLarge }).promise;

                newPages.splice(insertIndex + 1 + pageIdx, 0, {
                    id: `added-${pageIdx}-${Date.now()}-${Math.random()}`,
                    fileIndex: 0, pageIndex: pageIdx, rotation: 0,
                    thumbnail: canvasSmall.toDataURL('image/jpeg', 0.7),
                    thumbnailLarge: canvasLarge.toDataURL('image/jpeg', 0.85),
                    fileName: file.name
                });
            }
            pdf.destroy();
            setFiles(prev => [...prev, file]);
            saveToHistory(newPages);
            setPages(newPages);
        } else if (file.type.startsWith('image/')) {
            // Handle Image
            const reader = new FileReader();
            reader.onload = (event) => {
                const img = new window.Image();
                img.onload = () => {
                    // Create thumbnail
                    const scale = 0.35;
                    const canvasSmall = document.createElement('canvas');
                    canvasSmall.width = img.width * scale;
                    canvasSmall.height = img.height * scale;
                    canvasSmall.getContext('2d').drawImage(img, 0, 0, canvasSmall.width, canvasSmall.height);

                    // Create large preview
                    const canvasLarge = document.createElement('canvas');
                    canvasLarge.width = img.width;
                    canvasLarge.height = img.height;
                    canvasLarge.getContext('2d').drawImage(img, 0, 0);

                    const newPages = [...pages];
                    newPages.splice(insertIndex + 1, 0, {
                        id: `img-${Date.now()}`,
                        rotation: 0,
                        isImage: true,
                        thumbnail: canvasSmall.toDataURL('image/jpeg', 0.7),
                        thumbnailLarge: canvasLarge.toDataURL('image/jpeg', 0.85),
                        fileName: file.name
                    });
                    saveToHistory(newPages);
                    setPages(newPages);
                };
                img.src = event.target.result;
            };
            reader.readAsDataURL(file);
        }
        e.target.value = '';
    };

    const updateTextPageContent = (pageId, content) => {
        setPages(prev => prev.map(p =>
            p.id === pageId ? { ...p, textContent: content } : p
        ));
    };

    const clearAll = () => {
        setFiles([]); setPages([]); setCurrentPage(0); setDownloadUrl(null);
        historyRef.current = []; historyIndexRef.current = -1; setCanUndo(false); setCanRedo(false);
    };

    const handleDragStart = (e, i) => { setDragIndex(i); e.dataTransfer.effectAllowed = 'move'; };
    const handlePageDrop = (e, i) => {
        e.preventDefault();
        if (dragIndex === null || dragIndex === i) return;
        const newPages = [...pages];
        const [item] = newPages.splice(dragIndex, 1);
        newPages.splice(i, 0, item);
        saveToHistory(newPages);
        setPages(newPages);
        setDragIndex(null);
    };

    const abortControllerRef = useRef(null);

    const handleSubmit = async () => {
        if (!pages.length) { setError('Upload PDF trước.'); return; }
        if (!command.trim()) { setError('Nhập lệnh.'); return; }

        setLoading(true); setError(''); setSuccess(''); setDownloadUrl(null);
        setShowCommandPanel(false); // Close dialog immediately

        // Create abort controller for cancel
        abortControllerRef.current = new AbortController();

        const formData = new FormData();
        files.forEach(f => formData.append('files', f));
        formData.append('command', command);
        formData.append('api_key', apiKey);
        formData.append('model', 'gemini-2.5-flash-lite');
        formData.append('file_info', JSON.stringify(files.map(f => ({ name: f.name }))));

        try {
            const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:8000';
            const res = await axios.post(`${apiUrl}/process`, formData, {
                responseType: 'blob',
                signal: abortControllerRef.current.signal
            });

            const blob = new Blob([res.data]);
            const url = window.URL.createObjectURL(blob);
            setDownloadUrl(url);
            setDownloadFilename(res.headers['content-type']?.includes('zip') ? 'result.zip' : 'result.pdf');

            // Load result PDF into preview
            if (!res.headers['content-type']?.includes('zip')) {
                try {
                    const arrayBuffer = await blob.arrayBuffer();
                    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
                    const newPages = [];

                    for (let i = 0; i < pdf.numPages; i++) {
                        const page = await pdf.getPage(i + 1);
                        const viewportSmall = page.getViewport({ scale: 0.35 });
                        const canvasSmall = document.createElement('canvas');
                        canvasSmall.height = viewportSmall.height;
                        canvasSmall.width = viewportSmall.width;
                        await page.render({ canvasContext: canvasSmall.getContext('2d'), viewport: viewportSmall }).promise;

                        const viewportLarge = page.getViewport({ scale: 1.8 });
                        const canvasLarge = document.createElement('canvas');
                        canvasLarge.height = viewportLarge.height;
                        canvasLarge.width = viewportLarge.width;
                        await page.render({ canvasContext: canvasLarge.getContext('2d'), viewport: viewportLarge }).promise;

                        newPages.push({
                            id: `result-${i}-${Date.now()}`,
                            fileIndex: 0, pageIndex: i, rotation: 0,
                            thumbnail: canvasSmall.toDataURL('image/jpeg', 0.7),
                            thumbnailLarge: canvasLarge.toDataURL('image/jpeg', 0.85),
                            fileName: 'Kết quả'
                        });
                    }
                    pdf.destroy();
                    // Save current state to history before replacing with AI result
                    // This ensures user can undo back to pre-AI state
                    if (pages.length > 0) {
                        // First, save current pages state (pre-AI)
                        historyRef.current = historyRef.current.slice(0, historyIndexRef.current + 1);
                        historyRef.current.push(JSON.parse(JSON.stringify(pages)));
                        historyIndexRef.current = historyRef.current.length - 1;
                    }
                    // Then save the new AI result
                    saveToHistory(newPages);
                    setPages(newPages);
                    setCurrentPage(0);
                } catch (e) {
                    console.error('Error loading result PDF:', e);
                }
            }

            setSuccess('Thành công!');
        } catch (err) {
            if (axios.isCancel(err)) {
                setError('Đã huỷ.');
            } else if (err.response?.data) {
                const r = new FileReader();
                r.onload = () => { try { setError(JSON.parse(r.result).detail); } catch { setError('Lỗi xử lý.'); } };
                r.readAsText(err.response.data);
            } else {
                setError(err.message || 'Lỗi kết nối server.');
            }
        } finally {
            setLoading(false);
            abortControllerRef.current = null;
        }
    };

    const handleCancel = () => {
        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
        }
    };

    return (
        <ThemeProvider theme={theme}>
            <CssBaseline />
            <Box sx={{ display: 'flex', flexDirection: 'column', height: '100vh', bgcolor: '#f8fafc', position: 'relative' }}>

                {/* LOADING OVERLAY */}
                {loading && (
                    <Box sx={{
                        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
                        bgcolor: 'rgba(0,0,0,0.7)', zIndex: 9999,
                        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3
                    }}>
                        <CircularProgress size={56} sx={{ color: 'white' }} />
                        <Typography variant="h6" sx={{ color: 'white', fontWeight: 500 }}>
                            AI đang xử lý...
                        </Typography>
                        <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.7)' }}>
                            {command.slice(0, 50)}{command.length > 50 && '...'}
                        </Typography>
                        <Button
                            variant="outlined"
                            onClick={handleCancel}
                            sx={{
                                mt: 2, color: 'white', borderColor: 'rgba(255,255,255,0.5)',
                                '&:hover': { borderColor: 'white', bgcolor: 'rgba(255,255,255,0.1)' }
                            }}
                        >
                            Huỷ
                        </Button>
                    </Box>
                )}

                {/* HEADER */}
                <Box sx={{
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    px: 3, py: 1.5, bgcolor: 'white',
                    borderBottom: '1px solid', borderColor: 'grey.200',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
                }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                        {/* Logo */}
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <img
                                src="/logo.png"
                                alt="PromptDF Logo"
                                style={{ width: 32, height: 32, borderRadius: 6 }}
                            />
                            <Typography sx={{ fontWeight: 700, fontSize: '1.1rem', color: '#1e293b' }}>
                                PromptDF
                            </Typography>
                        </Box>

                        {files.length > 0 && (
                            <>
                                <Divider orientation="vertical" flexItem sx={{ mx: 1 }} />
                                <Typography variant="body2" sx={{ color: 'grey.600' }}>
                                    {files[0]?.name.slice(0, 25)}{files[0]?.name.length > 25 && '...'}
                                    {files.length > 1 && <span style={{ color: '#5046e5' }}> +{files.length - 1}</span>}
                                </Typography>
                            </>
                        )}
                    </Box>

                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                        {/* Undo/Redo */}
                        <Box sx={{ display: 'flex', gap: 0.5 }}>
                            <Tooltip title="Hoàn tác (Ctrl+Z)">
                                <span>
                                    <IconButton size="small" onClick={undo} disabled={!canUndo}
                                        sx={{ color: canUndo ? 'grey.700' : 'grey.400' }}>
                                        <Undo sx={{ fontSize: 20 }} />
                                    </IconButton>
                                </span>
                            </Tooltip>
                            <Tooltip title="Làm lại (Ctrl+Y)">
                                <span>
                                    <IconButton size="small" onClick={redo} disabled={!canRedo}
                                        sx={{ color: canRedo ? 'grey.700' : 'grey.400' }}>
                                        <Redo sx={{ fontSize: 20 }} />
                                    </IconButton>
                                </span>
                            </Tooltip>
                        </Box>

                        <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />

                        <input ref={fileInputRef} type="file" multiple accept=".pdf" onChange={handleFileChange} hidden />
                        <Button
                            variant="outlined"
                            startIcon={<CloudUpload />}
                            onClick={() => fileInputRef.current?.click()}
                            sx={{ borderColor: 'grey.300', color: 'grey.700', '&:hover': { borderColor: 'primary.main', bgcolor: 'primary.light', color: 'white' } }}
                        >
                            Upload
                        </Button>
                        <Button
                            variant="contained"
                            startIcon={<AutoAwesome />}
                            onClick={() => setShowCommandPanel(true)}
                            sx={{
                                background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
                                color: 'white',
                                fontWeight: 600,
                                px: 2.5,
                                boxShadow: '0 4px 15px rgba(102, 126, 234, 0.4)',
                                animation: 'pulse 2s infinite',
                                '@keyframes pulse': {
                                    '0%, 100%': { boxShadow: '0 4px 15px rgba(102, 126, 234, 0.4)' },
                                    '50%': { boxShadow: '0 4px 25px rgba(102, 126, 234, 0.7)' }
                                },
                                '&:hover': {
                                    background: 'linear-gradient(135deg, #5a6fd6 0%, #6a4190 100%)',
                                    boxShadow: '0 6px 20px rgba(102, 126, 234, 0.5)'
                                }
                            }}
                        >
                            AI Command
                        </Button>
                        {downloadUrl && (
                            <Button
                                variant="contained"
                                startIcon={<Download />}
                                href={downloadUrl}
                                download={downloadFilename}
                                sx={{ bgcolor: '#22c55e', '&:hover': { bgcolor: '#16a34a' } }}
                            >
                                Download
                            </Button>
                        )}
                    </Box>
                </Box>

                {/* MAIN */}
                <Box sx={{ display: 'flex', flex: 1, overflow: 'hidden' }}>

                    {/* SIDEBAR */}
                    <Box sx={{
                        width: sidebarWidth, bgcolor: 'white',
                        display: 'flex', flexDirection: 'column', position: 'relative',
                        '&::-webkit-scrollbar': { width: 6 },
                        '&::-webkit-scrollbar-thumb': { bgcolor: 'grey.300', borderRadius: 3 }
                    }}>
                        {/* Resize handle */}
                        <Box
                            onMouseDown={handleMouseDown}
                            sx={{
                                position: 'absolute', right: 0, top: 0, bottom: 0, width: 4,
                                cursor: 'col-resize', bgcolor: isResizing ? 'primary.main' : 'transparent',
                                transition: 'background-color 0.15s',
                                '&:hover': { bgcolor: 'primary.light' },
                                zIndex: 10
                            }}
                        />
                        {/* FILE LIST HEADER */}
                        {files.length > 0 && (
                            <Box sx={{ p: 1.5, borderBottom: '1px solid', borderColor: 'grey.100', flexShrink: 0 }}>
                                <Typography variant="caption" sx={{ color: 'grey.500', fontWeight: 600, mb: 1, display: 'block' }}>
                                    Files ({files.length})
                                </Typography>
                                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                                    {files.map((file, idx) => {
                                        const pageCount = pages.filter(p => p.fileName === file.name).length;
                                        return (
                                            <Box key={idx} sx={{
                                                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                                px: 1, py: 0.5, bgcolor: 'grey.50', borderRadius: 1,
                                                '&:hover .file-x': { opacity: 1 }
                                            }}>
                                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0, flex: 1 }}>
                                                    <InsertDriveFile sx={{ fontSize: 14, color: 'primary.main', flexShrink: 0 }} />
                                                    <Typography variant="caption" sx={{
                                                        color: 'grey.700', fontSize: '0.7rem',
                                                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'
                                                    }}>
                                                        {file.name.length > 12 ? file.name.slice(0, 12) + '...' : file.name}
                                                    </Typography>
                                                    <Typography variant="caption" sx={{ color: 'primary.main', fontWeight: 600, fontSize: '0.65rem' }}>
                                                        +{pageCount}
                                                    </Typography>
                                                </Box>
                                                <IconButton
                                                    className="file-x"
                                                    size="small"
                                                    onClick={() => deleteFile(file.name)}
                                                    sx={{ opacity: 0, width: 18, height: 18, transition: 'opacity 0.15s' }}
                                                >
                                                    <Close sx={{ fontSize: 12, color: '#ef4444' }} />
                                                </IconButton>
                                            </Box>
                                        );
                                    })}
                                </Box>
                            </Box>
                        )}

                        {/* PAGES LIST */}
                        <Box sx={{ flex: 1, overflowY: 'auto', py: 2, px: 1.5 }}>
                            {loadingPages && <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}><CircularProgress size={28} /></Box>}

                            {pages.map((page, i) => (
                                <Box key={page.id} sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', mb: 2 }}>
                                    <Box
                                        draggable
                                        onDragStart={(e) => handleDragStart(e, i)}
                                        onDragOver={(e) => e.preventDefault()}
                                        onDrop={(e) => handlePageDrop(e, i)}
                                        onClick={() => setCurrentPage(i)}
                                        sx={{
                                            position: 'relative', cursor: 'pointer',
                                            p: 0.5, borderRadius: 1.5,
                                            border: '2px solid',
                                            borderColor: currentPage === i ? 'primary.main' : 'transparent',
                                            bgcolor: currentPage === i ? 'rgba(80, 70, 229, 0.04)' : 'transparent',
                                            transition: 'all 0.15s ease',
                                            '&:hover': {
                                                borderColor: currentPage === i ? 'primary.main' : 'grey.300',
                                                '& .thumb-actions': { opacity: 1 }
                                            }
                                        }}
                                    >
                                        <Box sx={{
                                            width: 110, height: 145, borderRadius: 1, overflow: 'hidden',
                                            bgcolor: page.isBlank || page.isTextPage ? 'grey.100' : 'white',
                                            boxShadow: '0 2px 8px rgba(0,0,0,0.08)',
                                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                                            flexDirection: 'column',
                                            transform: `rotate(${page.rotation || 0}deg)`
                                        }}>
                                            {page.thumbnail ? (
                                                <img src={page.thumbnail} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                            ) : page.isTextPage ? (
                                                <>
                                                    <TextFields sx={{ fontSize: 28, color: 'primary.main', mb: 0.5 }} />
                                                    <Typography variant="caption" color="grey.500" sx={{ fontSize: '0.6rem' }}>
                                                        {page.textContent ? `${page.textContent.slice(0, 20)}...` : 'Trang văn bản'}
                                                    </Typography>
                                                </>
                                            ) : (
                                                <Typography variant="caption" color="grey.400">Blank</Typography>
                                            )}
                                        </Box>

                                        {/* Hover actions */}
                                        <Box className="thumb-actions" sx={{
                                            position: 'absolute', bottom: 8, left: '50%', transform: 'translateX(-50%)',
                                            display: 'flex', gap: 0.5, opacity: 0, transition: 'opacity 0.15s',
                                            bgcolor: 'rgba(255,255,255,0.95)', borderRadius: 1, p: 0.3,
                                            boxShadow: '0 2px 8px rgba(0,0,0,0.15)'
                                        }}>
                                            {[
                                                { icon: <ContentCopy sx={{ fontSize: 14 }} />, fn: duplicatePage, tip: 'Nhân đôi' },
                                                { icon: <RotateRight sx={{ fontSize: 14 }} />, fn: rotatePage, tip: 'Xoay' },
                                                { icon: <DeleteOutline sx={{ fontSize: 14, color: '#ef4444' }} />, fn: deletePage, tip: 'Xóa' }
                                            ].map((a, idx) => (
                                                <Tooltip key={idx} title={a.tip} placement="top">
                                                    <IconButton size="small" onClick={(e) => { e.stopPropagation(); a.fn(i); }}
                                                        sx={{ width: 26, height: 26 }}>
                                                        {a.icon}
                                                    </IconButton>
                                                </Tooltip>
                                            ))}
                                        </Box>
                                    </Box>

                                    {/* Page info */}
                                    <Box sx={{ mt: 0.5, textAlign: 'center', maxWidth: '100%' }}>
                                        <Typography sx={{
                                            fontWeight: 700, fontSize: '0.85rem',
                                            color: 'primary.main',
                                            bgcolor: 'rgba(80, 70, 229, 0.1)',
                                            px: 1, py: 0.2, borderRadius: 1,
                                            display: 'inline-block'
                                        }}>
                                            {i + 1}
                                        </Typography>
                                        <Typography variant="caption" sx={{
                                            display: 'block', color: 'grey.500', fontSize: '0.6rem', mt: 0.3,
                                            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 110
                                        }}>
                                            {page.fileName ? `${page.fileName.slice(0, 12)}${page.fileName.length > 12 ? '...' : ''} - Tr.${(page.pageIndex || 0) + 1}` : 'Blank'}
                                        </Typography>
                                    </Box>

                                    {/* Add button */}
                                    <Tooltip title="Thêm trang">
                                        <IconButton size="small" onClick={(e) => handleAddPageMenu(e, i)}
                                            sx={{ mt: 0.5, width: 22, height: 22, bgcolor: 'grey.100', '&:hover': { bgcolor: 'primary.light', color: 'white' } }}>
                                            <Add sx={{ fontSize: 14 }} />
                                        </IconButton>
                                    </Tooltip>
                                </Box>
                            ))}

                            {!pages.length && !loadingPages && (
                                <Box sx={{ textAlign: 'center', py: 6 }}>
                                    <CloudUpload sx={{ fontSize: 40, color: 'grey.300', mb: 1 }} />
                                    <Typography variant="body2" color="grey.400">Upload PDF</Typography>
                                </Box>
                            )}
                        </Box>

                        {/* Clear all */}
                        {pages.length > 0 && (
                            <Box sx={{ p: 1.5, borderTop: '1px solid', borderColor: 'grey.100', flexShrink: 0 }}>
                                <Button fullWidth size="small" variant="outlined" color="error" startIcon={<DeleteOutline />}
                                    onClick={() => setShowConfirmClear(true)}>
                                    Xóa tất cả
                                </Button>
                            </Box>
                        )}
                    </Box>

                    {/* PREVIEW AREA */}
                    <Box onDragOver={(e) => e.preventDefault()} onDrop={handleDrop}
                        sx={{ flex: 1, bgcolor: '#525659', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>

                        {pages.length ? (
                            <>
                                {/* Continuous scroll preview - Chrome style */}
                                <Box sx={{
                                    flex: 1, overflow: 'auto',
                                    display: 'flex', flexDirection: 'column', alignItems: 'center',
                                    py: 3, gap: 2,
                                    bgcolor: '#525659'
                                }}>
                                    {pages.map((page, index) => {
                                        const pageWidth = 595 * zoom / 100;
                                        const pageHeight = 842 * zoom / 100;
                                        return (
                                            <Box
                                                key={page.id}
                                                onClick={() => setCurrentPage(index)}
                                                sx={{
                                                    width: pageWidth,
                                                    minHeight: pageHeight,
                                                    bgcolor: 'white',
                                                    boxShadow: currentPage === index
                                                        ? '0 0 0 3px #5046e5, 0 4px 12px rgba(0,0,0,0.3)'
                                                        : '0 2px 8px rgba(0,0,0,0.2)',
                                                    cursor: 'pointer',
                                                    flexShrink: 0,
                                                    overflow: 'hidden',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center'
                                                }}
                                            >
                                                {page.isTextPage ? (
                                                    <textarea
                                                        value={page.textContent || ''}
                                                        onChange={(e) => updateTextPageContent(page.id, e.target.value)}
                                                        onClick={(e) => e.stopPropagation()}
                                                        placeholder="Nhập nội dung văn bản tại đây..."
                                                        style={{
                                                            width: '100%', height: '100%',
                                                            minHeight: pageHeight,
                                                            border: 'none', outline: 'none', resize: 'none',
                                                            fontFamily: 'Times New Roman, serif',
                                                            fontSize: `${14 * zoom / 100}px`,
                                                            lineHeight: 1.6,
                                                            padding: `${32 * zoom / 100}px`,
                                                            boxSizing: 'border-box'
                                                        }}
                                                    />
                                                ) : page.thumbnailLarge ? (
                                                    <img
                                                        src={page.thumbnailLarge}
                                                        alt=""
                                                        style={{
                                                            width: '100%',
                                                            height: 'auto',
                                                            display: 'block'
                                                        }}
                                                    />
                                                ) : (
                                                    <Typography color="grey.400">Blank</Typography>
                                                )}
                                            </Box>
                                        );
                                    })}
                                </Box>

                                {/* Controls bar */}
                                <Box sx={{
                                    display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 1,
                                    py: 1, px: 2, bgcolor: '#323639'
                                }}>
                                    <Box sx={{ px: 2, py: 0.5, bgcolor: 'rgba(255,255,255,0.1)', borderRadius: 1 }}>
                                        <Typography variant="body2" sx={{ color: 'white', fontWeight: 500 }}>
                                            {currentPage + 1} / {pages.length}
                                        </Typography>
                                    </Box>

                                    <Divider orientation="vertical" flexItem sx={{ bgcolor: 'rgba(255,255,255,0.2)', mx: 1 }} />

                                    <IconButton size="small" onClick={() => setZoom(z => Math.max(25, z - 5))} sx={{ color: 'white' }}>
                                        <ZoomOut fontSize="small" />
                                    </IconButton>
                                    <Box sx={{ px: 1.5, py: 0.3, bgcolor: 'rgba(255,255,255,0.1)', borderRadius: 1, minWidth: 50, textAlign: 'center' }}>
                                        <Typography variant="body2" sx={{ color: 'white' }}>{zoom}%</Typography>
                                    </Box>
                                    <IconButton size="small" onClick={() => setZoom(z => Math.min(200, z + 5))} sx={{ color: 'white' }}>
                                        <ZoomIn fontSize="small" />
                                    </IconButton>
                                </Box>
                            </>
                        ) : (
                            <Box
                                onClick={() => fileInputRef.current?.click()}
                                sx={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                            >
                                <Box sx={{
                                    p: 4, border: '2px dashed rgba(255,255,255,0.3)', borderRadius: 3,
                                    textAlign: 'center', color: 'rgba(255,255,255,0.7)',
                                    transition: 'all 0.2s',
                                    '&:hover': { borderColor: 'rgba(255,255,255,0.5)', bgcolor: 'rgba(255,255,255,0.05)' }
                                }}>
                                    <CloudUpload sx={{ fontSize: 56, opacity: 0.6, mb: 2 }} />
                                    <Typography variant="h6" sx={{ fontWeight: 500 }}>Kéo thả PDF vào đây</Typography>
                                    <Typography variant="body2" sx={{ opacity: 0.6, mt: 0.5 }}>hoặc click để Upload</Typography>
                                </Box>
                            </Box>
                        )}
                    </Box>
                </Box>

                {/* COMMAND DIALOG */}
                <Dialog open={showCommandPanel} onClose={() => setShowCommandPanel(false)} maxWidth="sm" fullWidth
                    PaperProps={{ sx: { borderRadius: 3 } }}>
                    <Box sx={{ p: 3 }}>
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 3 }}>
                            <Typography variant="h6" sx={{ fontWeight: 600 }}>🤖 AI Command</Typography>
                            <IconButton size="small" onClick={() => setShowCommandPanel(false)}><Close /></IconButton>
                        </Box>
                        <TextField label="API Key (tuỳ chọn)" type="password" fullWidth size="small" value={apiKey} onChange={(e) => handleApiKeyChange(e.target.value)} sx={{ mb: 2 }} />
                        <TextField label="Lệnh xử lý" multiline rows={3} fullWidth value={command} onChange={(e) => setCommand(e.target.value)} placeholder="VD: Gộp tất cả, xoay 90 độ..." sx={{ mb: 2 }} />
                        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
                        {success && <Alert severity="success" sx={{ mb: 2 }}>{success}</Alert>}
                        <Button fullWidth variant="contained" onClick={handleSubmit} disabled={loading || !pages.length}
                            startIcon={loading ? <CircularProgress size={18} color="inherit" /> : <Send />}
                            sx={{ py: 1.2 }}>
                            {loading ? 'Đang xử lý...' : 'Thực thi'}
                        </Button>
                    </Box>
                </Dialog>

                {/* CONFIRM DELETE DIALOG */}
                <Dialog open={showConfirmClear} onClose={() => setShowConfirmClear(false)}
                    PaperProps={{ sx: { borderRadius: 2, p: 1 } }}>
                    <Box sx={{ p: 3, textAlign: 'center' }}>
                        <DeleteOutline sx={{ fontSize: 48, color: '#ef4444', mb: 2 }} />
                        <Typography variant="h6" sx={{ fontWeight: 600, mb: 1 }}>
                            Xóa tất cả?
                        </Typography>
                        <Typography variant="body2" color="grey.600" sx={{ mb: 3 }}>
                            Bạn sẽ xóa {pages.length} trang và {files.length} file. Không thể hoàn tác!
                        </Typography>
                        <Box sx={{ display: 'flex', gap: 1.5 }}>
                            <Button fullWidth variant="outlined" onClick={() => setShowConfirmClear(false)}>
                                Hủy
                            </Button>
                            <Button fullWidth variant="contained" color="error"
                                onClick={() => { clearAll(); setShowConfirmClear(false); }}>
                                Xóa tất cả
                            </Button>
                        </Box>
                    </Box>
                </Dialog>

                {/* Status */}
                {(success || error) && !showCommandPanel && (
                    <Box sx={{ px: 3, py: 1, bgcolor: success ? '#dcfce7' : '#fee2e2' }}>
                        <Typography variant="body2" sx={{ color: success ? '#166534' : '#dc2626' }}>{success || error}</Typography>
                    </Box>
                )}

                {/* INTRO POPUP */}
                <Dialog
                    open={showIntro}
                    onClose={() => { setShowIntro(false); localStorage.setItem('promptdf_intro_seen', 'true'); }}
                    maxWidth="sm"
                    PaperProps={{ sx: { borderRadius: 2 } }}
                >
                    <Box sx={{ p: 4 }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 3 }}>
                            <img src="/logo.png" alt="PromptDF" style={{ width: 48, height: 48, borderRadius: 8 }} />
                            <Box>
                                <Typography variant="h5" sx={{ fontWeight: 700 }}>
                                    Chào mừng đến PromptDF!
                                </Typography>
                                <Typography color="grey.600">
                                    Công cụ xử lý PDF thông minh với AI
                                </Typography>
                            </Box>
                        </Box>

                        <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1.5 }}>
                            Tính năng chính:
                        </Typography>
                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, mb: 3 }}>
                            <Typography>• <b>AI Command</b> - Ra lệnh bằng tiếng Việt để xử lý PDF</Typography>
                            <Typography>• <b>Thêm trang</b> - Upload PDF/ảnh hoặc tạo trang văn bản</Typography>
                            <Typography>• <b>Chỉnh sửa</b> - Xoay, xóa, sao chép, kéo thả sắp xếp</Typography>
                            <Typography>• <b>Hoàn tác</b> - Ctrl+Z để undo mọi thao tác</Typography>
                        </Box>

                        <Typography variant="body2" color="grey.500" sx={{ mb: 3 }}>
                            Ví dụ lệnh AI: "Xóa trang 1, 3", "Xoay tất cả 90 độ", "Ghép trang đầu của mỗi file"
                        </Typography>

                        <Button
                            fullWidth
                            variant="contained"
                            onClick={() => { setShowIntro(false); localStorage.setItem('promptdf_intro_seen', 'true'); }}
                            sx={{ py: 1.2 }}
                        >
                            Bắt đầu sử dụng
                        </Button>
                    </Box>
                </Dialog>


                {/* Add Page Menu */}
                <Menu
                    anchorEl={addMenuAnchor}
                    open={Boolean(addMenuAnchor)}
                    onClose={handleAddPageClose}
                    anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
                    transformOrigin={{ vertical: 'top', horizontal: 'center' }}
                >
                    <MenuItem onClick={handleAddPageUpload}>
                        <ListItemIcon><Image fontSize="small" /></ListItemIcon>
                        <ListItemText>Upload File (PDF/Ảnh)</ListItemText>
                    </MenuItem>
                    <MenuItem onClick={handleAddPageText}>
                        <ListItemIcon><TextFields fontSize="small" /></ListItemIcon>
                        <ListItemText>Trang văn bản</ListItemText>
                    </MenuItem>
                </Menu>

                {/* Hidden file input for add page */}
                <input
                    ref={addPageInputRef}
                    type="file"
                    accept=".pdf,image/*"
                    onChange={handleAddPageFileChange}
                    hidden
                />
            </Box>
        </ThemeProvider>
    );
}

export default App;
