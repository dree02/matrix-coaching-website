'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  FileText,
  ImagePlus,
  RotateCw,
  Trash2,
  Upload,
  X
} from 'lucide-react'

export interface PhotoPageItem {
  id: string
  file: File
  url: string
  rotation: number // clockwise degrees: 0, 90, 180, 270
}

export interface AnswerSheetPickerProps {
  mode: 'pdf' | 'camera'
  onModeChange: (mode: 'pdf' | 'camera') => void
  pdfFile: File | null
  onPdfFileChange: (file: File | null) => void
  photos: PhotoPageItem[]
  onPhotosChange: (photos: PhotoPageItem[]) => void
  allowMultiplePdfs?: boolean
  extraPdfFiles?: File[]
  onExtraPdfFilesChange?: (files: File[]) => void
  disabled?: boolean
}

export default function AnswerSheetPicker({
  mode,
  onModeChange,
  pdfFile,
  onPdfFileChange,
  photos,
  onPhotosChange,
  allowMultiplePdfs = false,
  extraPdfFiles = [],
  onExtraPdfFilesChange,
  disabled = false
}: AnswerSheetPickerProps) {
  const [zoomPhotoId, setZoomPhotoId] = useState<string | null>(null)
  const [previewPdfUrl, setPreviewPdfUrl] = useState<string | null>(null)

  const activePdf = useMemo(() => {
    if (allowMultiplePdfs) {
      return extraPdfFiles[0] || pdfFile || null
    }
    return pdfFile
  }, [allowMultiplePdfs, extraPdfFiles, pdfFile])

  useEffect(() => {
    if (!activePdf) {
      setPreviewPdfUrl(null)
      return
    }
    const objUrl = URL.createObjectURL(activePdf)
    setPreviewPdfUrl(objUrl)
    return () => {
      URL.revokeObjectURL(objUrl)
    }
  }, [activePdf])

  const zoomedPhoto = useMemo(
    () => photos.find((p) => p.id === zoomPhotoId) || null,
    [photos, zoomPhotoId]
  )

  const handleAddPhotos = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return
    const next: PhotoPageItem[] = Array.from(fileList).map((file, idx) => ({
      id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      file,
      url: URL.createObjectURL(file),
      rotation: 0
    }))
    onPhotosChange([...photos, ...next])
  }

  const handleRotatePhoto = (id: string) => {
    onPhotosChange(
      photos.map((p) => (p.id === id ? { ...p, rotation: (p.rotation + 90) % 360 } : p))
    )
  }

  const handleDeletePhoto = (id: string) => {
    const target = photos.find((p) => p.id === id)
    if (target) {
      URL.revokeObjectURL(target.url)
    }
    if (zoomPhotoId === id) setZoomPhotoId(null)
    onPhotosChange(photos.filter((p) => p.id !== id))
  }

  const handleMovePhoto = (idx: number, dir: -1 | 1) => {
    const swapIdx = idx + dir
    if (swapIdx < 0 || swapIdx >= photos.length) return
    const copy = [...photos]
    const tmp = copy[idx]
    copy[idx] = copy[swapIdx]
    copy[swapIdx] = tmp
    onPhotosChange(copy)
  }

  const handlePdfInput = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return
    const arr = Array.from(fileList)
    if (allowMultiplePdfs && onExtraPdfFilesChange) {
      onExtraPdfFilesChange([...extraPdfFiles, ...arr])
    } else {
      onPdfFileChange(arr[0])
    }
  }

  const handleRemoveExtraPdf = (idx: number) => {
    if (!onExtraPdfFilesChange) return
    onExtraPdfFilesChange(extraPdfFiles.filter((_, i) => i !== idx))
  }

  return (
    <div className="space-y-4">
      {/* Mode Toggle */}
      <div className="inline-flex p-1 bg-slate-100 rounded-xl w-full sm:w-auto">
        <button
          type="button"
          onClick={() => onModeChange('camera')}
          disabled={disabled}
          className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
            mode === 'camera' ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500'
          }`}
        >
          <Camera size={14} /> Snap / Add Photos
          {photos.length > 0 && (
            <span className="bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded-full text-[10px]">
              {photos.length}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => onModeChange('pdf')}
          disabled={disabled}
          className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
            mode === 'pdf' ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500'
          }`}
        >
          <FileText size={14} /> Upload PDF
          {((allowMultiplePdfs ? extraPdfFiles.length : pdfFile ? 1 : 0) > 0) && (
            <span className="bg-primary-100 text-primary-800 px-1.5 py-0.5 rounded-full text-[10px]">
              {allowMultiplePdfs ? extraPdfFiles.length : 1}
            </span>
          )}
        </button>
      </div>

      {/* CAMERA / PHOTOS MODE */}
      {mode === 'camera' && (
        <div className="space-y-4">
          <div className="border-2 border-dashed border-slate-200 hover:border-emerald-400 rounded-2xl p-6 bg-slate-50/70 text-center transition-colors">
            <Camera size={32} className="mx-auto text-emerald-600 mb-2" />
            <p className="text-sm font-bold text-slate-800">
              {photos.length === 0
                ? 'Take clear photos of every answer sheet page'
                : `${photos.length} page${photos.length === 1 ? '' : 's'} added — check clarity below`}
            </p>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              Tap any photo to zoom in, rotate sideways pages, reorder, or delete blurry shots.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <label className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl cursor-pointer shadow-sm">
                <Camera size={15} /> Open Camera
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  disabled={disabled}
                  className="hidden"
                  onChange={(e) => {
                    handleAddPhotos(e.target.files)
                    e.currentTarget.value = ''
                  }}
                />
              </label>
              <label className="inline-flex items-center gap-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-bold text-xs px-4 py-2.5 rounded-xl cursor-pointer">
                <ImagePlus size={15} /> Add from Gallery
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={disabled}
                  className="hidden"
                  onChange={(e) => {
                    handleAddPhotos(e.target.files)
                    e.currentTarget.value = ''
                  }}
                />
              </label>
            </div>
          </div>

          {photos.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {photos.map((photo, idx) => (
                <div
                  key={photo.id}
                  className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs flex flex-col"
                >
                  <div className="px-2 py-1 bg-slate-100 border-b border-slate-200 flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-700">Page {idx + 1}</span>
                    <button
                      type="button"
                      onClick={() => setZoomPhotoId(photo.id)}
                      className="text-primary-600 hover:text-primary-700 text-[10px] font-bold inline-flex items-center gap-0.5"
                    >
                      <Eye size={11} /> Zoom
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setZoomPhotoId(photo.id)}
                    className="relative aspect-[3/4] bg-slate-900/5 overflow-hidden flex items-center justify-center p-1"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={photo.url}
                      alt={`Page ${idx + 1}`}
                      className="max-h-full max-w-full object-contain transition-transform duration-200"
                      style={{ transform: `rotate(${photo.rotation}deg)` }}
                    />
                  </button>
                  <div className="p-1.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-1">
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => handleMovePhoto(idx, -1)}
                        disabled={disabled || idx === 0}
                        className="p-1 rounded hover:bg-slate-200 text-slate-600 disabled:opacity-30"
                        title="Move earlier"
                      >
                        <ChevronLeft size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMovePhoto(idx, 1)}
                        disabled={disabled || idx === photos.length - 1}
                        className="p-1 rounded hover:bg-slate-200 text-slate-600 disabled:opacity-30"
                        title="Move later"
                      >
                        <ChevronRight size={13} />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRotatePhoto(photo.id)}
                      disabled={disabled}
                      className="p-1 rounded hover:bg-slate-200 text-slate-700"
                      title="Rotate 90° clockwise"
                    >
                      <RotateCw size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeletePhoto(photo.id)}
                      disabled={disabled}
                      className="p-1 rounded hover:bg-rose-100 text-rose-600"
                      title="Delete page"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* PDF MODE */}
      {mode === 'pdf' && (
        <div className="space-y-4">
          <div className="border-2 border-dashed border-slate-200 hover:border-primary-400 rounded-2xl p-6 transition-colors bg-slate-50/70 text-center">
            <FileText size={32} className="mx-auto text-slate-400 mb-2" />
            <p className="text-sm font-bold text-slate-800">
              {allowMultiplePdfs
                ? 'Choose one or more student PDFs (Adobe Scan)'
                : pdfFile
                  ? `Selected: ${pdfFile.name}`
                  : 'Choose your scanned answer sheet PDF'}
            </p>
            <p className="text-xs text-slate-500 mt-1 mb-4">
              Preview below to make sure all pages are clear and readable before submitting.
            </p>
            <label className="inline-flex items-center gap-1.5 bg-primary-600 hover:bg-primary-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl cursor-pointer shadow-sm">
              <Upload size={14} />{' '}
              {allowMultiplePdfs
                ? 'Add PDF Files'
                : pdfFile
                  ? 'Replace PDF'
                  : 'Choose PDF File'}
              <input
                type="file"
                multiple={allowMultiplePdfs}
                accept=".pdf,application/pdf"
                disabled={disabled}
                className="hidden"
                onChange={(e) => {
                  handlePdfInput(e.target.files)
                  e.currentTarget.value = ''
                }}
              />
            </label>
          </div>

          {allowMultiplePdfs && extraPdfFiles.length > 0 && (
            <div className="bg-slate-50 rounded-xl border border-slate-200 divide-y divide-slate-200">
              {extraPdfFiles.map((f, i) => (
                <div key={i} className="flex items-center justify-between px-3 py-2 text-xs">
                  <span className="font-semibold text-slate-700 truncate">{f.name}</span>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-slate-400">{(f.size / 1024 / 1024).toFixed(2)} MB</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveExtraPdf(i)}
                      disabled={disabled}
                      className="text-rose-600 hover:text-rose-700"
                      title="Remove PDF"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {!allowMultiplePdfs && pdfFile && previewPdfUrl && (
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-800 truncate">{pdfFile.name}</p>
                  <p className="text-[11px] text-slate-500">
                    {(pdfFile.size / 1024 / 1024).toFixed(2)} MB
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={previewPdfUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-bold text-primary-600 hover:text-primary-700 bg-primary-50 px-2.5 py-1.5 rounded-lg"
                  >
                    <ExternalLink size={12} /> Full Screen
                  </a>
                  <button
                    type="button"
                    onClick={() => onPdfFileChange(null)}
                    disabled={disabled}
                    className="inline-flex items-center gap-1 text-xs font-bold text-rose-600 hover:text-rose-700 bg-rose-50 px-2.5 py-1.5 rounded-lg"
                  >
                    <Trash2 size={12} /> Remove
                  </button>
                </div>
              </div>
              <iframe
                src={previewPdfUrl}
                title="PDF Preview"
                className="w-full h-96 bg-slate-100"
              />
            </div>
          )}
        </div>
      )}

      {/* FULLSCREEN PHOTO ZOOM MODAL */}
      {zoomedPhoto && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xs flex flex-col items-center justify-center p-4"
          onClick={() => setZoomPhotoId(null)}
        >
          <div
            className="w-full max-w-3xl bg-white rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-slate-900">
                Page {photos.findIndex((p) => p.id === zoomedPhoto.id) + 1} of {photos.length} — Check Handwriting Clarity
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleRotatePhoto(zoomedPhoto.id)}
                  className="inline-flex items-center gap-1 text-xs font-bold text-slate-700 bg-slate-200 hover:bg-slate-300 px-2.5 py-1.5 rounded-lg"
                >
                  <RotateCw size={13} /> Rotate
                </button>
                <button
                  type="button"
                  onClick={() => handleDeletePhoto(zoomedPhoto.id)}
                  className="inline-flex items-center gap-1 text-xs font-bold text-rose-700 bg-rose-100 hover:bg-rose-200 px-2.5 py-1.5 rounded-lg"
                >
                  <Trash2 size={13} /> Delete
                </button>
                <button
                  type="button"
                  onClick={() => setZoomPhotoId(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-700"
                >
                  <X size={16} />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-slate-900 flex items-center justify-center p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={zoomedPhoto.url}
                alt="Zoomed page preview"
                className="max-h-[75vh] max-w-full object-contain transition-transform duration-200"
                style={{ transform: `rotate(${zoomedPhoto.rotation}deg)` }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
