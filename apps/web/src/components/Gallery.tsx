/** Photo grid, full-screen viewer (zoom to read tiny serial numbers) and the add-photos flow. */
import { useEffect, useRef, useState } from 'react';
import { formatDate, formatTime, type Device, type MediaItem } from '@stt/core';
import { addPhotos, deleteMedia, getMediaBlob, PHOTO_TAGS, useMediaUrl } from '../services/media';
import { mediaRepo } from '../data/repos';
import { toast } from '../lib/events';
import { Button, Chip, cx, Field, Input, Select, Sheet } from './ui';

export function PhotoThumb({ item, onOpen }: { item: MediaItem; onOpen: () => void }) {
  const url = useMediaUrl(item.id, 'thumb');
  return (
    <button className="thumb" onClick={onOpen} title={item.caption}>
      {url ? <img src={url} alt={item.caption ?? ''} loading="lazy" /> : <span className="tiny muted">☁️</span>}
      {item.caption || item.tags[0] ? <span className="cap">{item.caption || item.tags.join(', ')}</span> : null}
    </button>
  );
}

export function Gallery({ items, empty }: { items: MediaItem[]; empty?: string }) {
  const [open, setOpen] = useState<number | null>(null);
  const sorted = [...items].sort((a, b) => b.takenAt.localeCompare(a.takenAt));
  if (!sorted.length) return <div className="empty small">{empty ?? 'No photos yet'}</div>;
  return (
    <>
      <div className="gallery">
        {sorted.map((m, i) => (
          <PhotoThumb key={m.id} item={m} onOpen={() => setOpen(i)} />
        ))}
      </div>
      {open !== null && sorted[open] ? <PhotoViewer items={sorted} index={open} onIndex={setOpen} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

export function PhotoViewer({ items, index, onIndex, onClose }: { items: MediaItem[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const item = items[index]!;
  const url = useMediaUrl(item.id, 'full');
  const [zoom, setZoom] = useState(false);
  const [editing, setEditing] = useState(false);
  const [caption, setCaption] = useState(item.caption ?? '');
  const touchX = useRef<number | null>(null);

  useEffect(() => {
    setZoom(false);
    setCaption(item.caption ?? '');
  }, [item.id, item.caption]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight' && index < items.length - 1) onIndex(index + 1);
      if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [index, items.length, onClose, onIndex]);

  const share = async () => {
    const blob = await getMediaBlob(item.id);
    if (!blob) return toast('Photo not downloaded yet', 'error');
    const file = new File([blob], `${item.caption || 'photo'}.jpg`, { type: 'image/jpeg' });
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: item.caption }).catch(() => undefined);
    else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = file.name;
      a.click();
    }
  };

  return (
    <div className="viewer" role="dialog" aria-modal>
      <div
        className="img-wrap"
        onTouchStart={(e) => (touchX.current = e.touches[0]?.clientX ?? null)}
        onTouchEnd={(e) => {
          if (zoom || touchX.current === null) return;
          const dx = (e.changedTouches[0]?.clientX ?? 0) - touchX.current;
          if (dx < -60 && index < items.length - 1) onIndex(index + 1);
          if (dx > 60 && index > 0) onIndex(index - 1);
          touchX.current = null;
        }}
      >
        {url ? <img src={url} alt={item.caption ?? ''} className={cx(zoom && 'zoomed')} onClick={() => setZoom(!zoom)} /> : <div className="spinner" />}
      </div>
      <div className="bar">
        <div className="grow">
          {editing ? (
            <input
              className="input"
              autoFocus
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              onBlur={async () => {
                setEditing(false);
                if (caption !== (item.caption ?? '')) await mediaRepo.patch(item.id, { caption });
              }}
            />
          ) : (
            <div onClick={() => setEditing(true)} style={{ cursor: 'text' }}>
              <div className="bold ellipsis">{item.caption || 'Tap to add a caption'}</div>
              <div className="tiny" style={{ opacity: 0.7 }}>
                {formatDate(item.takenAt)} {formatTime(item.takenAt)} · {index + 1}/{items.length}
                {item.tags.length ? ` · ${item.tags.join(', ')}` : ''}
              </div>
            </div>
          )}
        </div>
        <Button size="sm" onClick={() => setZoom(!zoom)} aria-label="Zoom">
          🔍
        </Button>
        <Button size="sm" onClick={share} aria-label="Share">
          ↗
        </Button>
        <Button
          size="sm"
          aria-label="Delete"
          onClick={async () => {
            if (!confirm('Delete this photo?')) return;
            await deleteMedia(item.id);
            if (items.length <= 1) onClose();
            else onIndex(Math.max(0, index - 1));
          }}
        >
          🗑
        </Button>
        <Button size="sm" onClick={onClose} aria-label="Close">
          ✕
        </Button>
      </div>
    </div>
  );
}

/** Camera / gallery buttons → tag & caption sheet → saved (and queued for cloud upload). */
export function AddPhotos({
  clientId,
  jobId,
  deviceId,
  devices,
  compact,
  onAdded,
}: {
  clientId: string;
  jobId?: string | null;
  deviceId?: string | null;
  devices?: Device[];
  compact?: boolean;
  onAdded?: (items: MediaItem[]) => void;
}) {
  const camRef = useRef<HTMLInputElement>(null);
  const pickRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[] | null>(null);
  const [caption, setCaption] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [device, setDevice] = useState<string>(deviceId ?? '');
  const [busy, setBusy] = useState(false);

  const picked = (list: FileList | null) => {
    if (list?.length) setFiles(Array.from(list));
  };
  const save = async () => {
    if (!files) return;
    setBusy(true);
    try {
      const added = await addPhotos(files, { clientId, jobId, deviceId: device || null, caption, tags });
      toast(`Saved ${added.length} photo${added.length === 1 ? '' : 's'}`, 'success');
      onAdded?.(added);
      setFiles(null);
      setCaption('');
      setTags([]);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save photo', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { picked(e.target.files); e.target.value = ''; }} />
      <input ref={pickRef} type="file" accept="image/*" multiple hidden onChange={(e) => { picked(e.target.files); e.target.value = ''; }} />
      <div className="row">
        <Button className={compact ? undefined : 'grow'} onClick={() => camRef.current?.click()}>
          📷 {compact ? 'Photo' : 'Take photo'}
        </Button>
        <Button className={compact ? undefined : 'grow'} onClick={() => pickRef.current?.click()}>
          🖼 {compact ? 'Gallery' : 'From gallery'}
        </Button>
      </div>
      <Sheet open={!!files} onClose={() => setFiles(null)} title={`${files?.length ?? 0} photo${files?.length === 1 ? '' : 's'}`}>
        <div className="stack">
          <Field label="Caption">
            <Input value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="e.g. Back of lounge TV — HDMI 2 is the decoder" autoFocus />
          </Field>
          <div className="chips">
            {PHOTO_TAGS.map((t) => (
              <Chip key={t} active={tags.includes(t)} onClick={() => setTags(tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t])}>
                {t}
              </Chip>
            ))}
          </div>
          {devices?.length ? (
            <Field label="Which device is this?">
              <Select value={device} onChange={(e) => setDevice(e.target.value)}>
                <option value="">— not a specific device —</option>
                {devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name || [d.make, d.model].filter(Boolean).join(' ') || d.type}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Button variant="primary" block busy={busy} onClick={save}>
            Save
          </Button>
        </div>
      </Sheet>
    </>
  );
}
