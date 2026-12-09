import { useState } from 'react';
import type { Device, DeviceType, MediaItem } from '@stt/core';
import { devicesRepo } from '../../data/repos';
import { Button, Field, Input, Select, Sheet, TextArea } from '../../components/ui';
import { AddPhotos, Gallery } from '../../components/Gallery';
import { toast } from '../../lib/events';

export const DEVICE_ICON: Record<DeviceType, string> = {
  laptop: '💻',
  desktop: '🖥️',
  tablet: '📱',
  phone: '📱',
  tv: '📺',
  decoder: '📡',
  router: '📶',
  printer: '🖨️',
  speaker: '🔊',
  camera: '📷',
  other: '🔌',
};

const TYPES = Object.keys(DEVICE_ICON) as DeviceType[];

type Draft = Omit<Device, 'id' | 'createdAt' | 'updatedAt'> & { id?: string };

export function DeviceEditor({ open, onClose, clientId, device }: { open: boolean; onClose: () => void; clientId: string; device?: Device | null }) {
  const [d, setD] = useState<Draft>(() => device ?? { clientId, type: 'laptop' });
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD({ ...d, [k]: v });
  return (
    <Sheet open={open} onClose={onClose} title={device ? 'Edit device' : 'Add device'}>
      <div className="stack">
        <div className="grid2">
          <Field label="Type">
            <Select value={d.type} onChange={(e) => set('type', e.target.value as DeviceType)}>
              {TYPES.map((t) => (
                <option key={t} value={t}>
                  {DEVICE_ICON[t]} {t}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Nickname">
            <Input value={d.name ?? ''} onChange={(e) => set('name', e.target.value)} placeholder="Lounge TV, Gran's laptop" />
          </Field>
        </div>
        <div className="grid2">
          <Field label="Make">
            <Input value={d.make ?? ''} onChange={(e) => set('make', e.target.value)} />
          </Field>
          <Field label="Model">
            <Input value={d.model ?? ''} onChange={(e) => set('model', e.target.value)} />
          </Field>
        </div>
        <div className="grid2">
          <Field label="Serial no.">
            <Input value={d.serial ?? ''} onChange={(e) => set('serial', e.target.value)} />
          </Field>
          <Field label="OS / firmware">
            <Input value={d.os ?? ''} onChange={(e) => set('os', e.target.value)} placeholder="Windows 11 23H2" />
          </Field>
        </div>
        <Field label="Specs">
          <TextArea rows={2} value={d.specs ?? ''} onChange={(e) => set('specs', e.target.value)} placeholder="i5-8250U, 8 GB RAM (1 slot free), 256 GB SSD" />
        </Field>
        <Field label="Ports & connections">
          <TextArea rows={2} value={d.ports ?? ''} onChange={(e) => set('ports', e.target.value)} placeholder="HDMI 1 = decoder, HDMI 2 = soundbar (ARC)" />
        </Field>
        <div className="grid3">
          <Field label="Room">
            <Input value={d.room ?? ''} onChange={(e) => set('room', e.target.value)} />
          </Field>
          <Field label="Bought">
            <Input type="date" value={d.purchaseDate ?? ''} onChange={(e) => set('purchaseDate', e.target.value)} />
          </Field>
          <Field label="Warranty until">
            <Input type="date" value={d.warrantyUntil ?? ''} onChange={(e) => set('warrantyUntil', e.target.value)} />
          </Field>
        </div>
        <Field label="Notes">
          <TextArea rows={2} value={d.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />
        </Field>
        <div className="row">
          {device ? (
            <Button
              variant="danger"
              onClick={async () => {
                if (!confirm('Remove this device?')) return;
                await devicesRepo.remove(device.id);
                onClose();
              }}
            >
              Delete
            </Button>
          ) : null}
          <Button
            variant="primary"
            className="grow"
            busy={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await devicesRepo.save({ ...d, clientId } as Device);
                toast('Device saved', 'success');
                onClose();
              } finally {
                setBusy(false);
              }
            }}
          >
            Save
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

export function DevicesPanel({ clientId, devices, media }: { clientId: string; devices: Device[]; media: MediaItem[] }) {
  const [edit, setEdit] = useState<{ device: Device | null } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <div className="stack">
      <Button onClick={() => setEdit({ device: null })}>+ Add device</Button>
      {devices.length ? (
        <div className="stack">
          {[...devices]
            .sort((a, b) => a.type.localeCompare(b.type))
            .map((d) => {
              const photos = media.filter((m) => m.deviceId === d.id);
              const isOpen = openId === d.id;
              return (
                <div key={d.id} className="card">
                  <div className="row" onClick={() => setOpenId(isOpen ? null : d.id)} style={{ cursor: 'pointer' }}>
                    <div style={{ fontSize: '1.6rem' }}>{DEVICE_ICON[d.type]}</div>
                    <div className="grow">
                      <div className="bold">{d.name || [d.make, d.model].filter(Boolean).join(' ') || d.type}</div>
                      <div className="tiny muted ellipsis">{[d.make, d.model, d.room, d.os].filter(Boolean).join(' · ')}</div>
                    </div>
                    {photos.length ? <span className="tiny muted">📷 {photos.length}</span> : null}
                  </div>
                  {isOpen ? (
                    <div className="stack mt">
                      {d.serial ? <div className="secret-row"><span className="k">Serial</span><span className="v">{d.serial}</span></div> : null}
                      {d.specs ? <div className="secret-row"><span className="k">Specs</span><span className="v pre">{d.specs}</span></div> : null}
                      {d.ports ? <div className="secret-row"><span className="k">Ports</span><span className="v pre">{d.ports}</span></div> : null}
                      {d.warrantyUntil ? <div className="secret-row"><span className="k">Warranty</span><span className="v">until {d.warrantyUntil}</span></div> : null}
                      {d.notes ? <div className="small pre">{d.notes}</div> : null}
                      <Gallery items={photos} empty="No photos of this device yet" />
                      <AddPhotos clientId={clientId} deviceId={d.id} compact />
                      <Button size="sm" onClick={() => setEdit({ device: d })}>
                        Edit details
                      </Button>
                    </div>
                  ) : null}
                </div>
              );
            })}
        </div>
      ) : (
        <div className="empty small">Record their TV, laptop, router… so you can help over the phone.</div>
      )}
      {edit ? <DeviceEditor key={edit.device?.id ?? 'new'} open onClose={() => setEdit(null)} clientId={clientId} device={edit.device} /> : null}
    </div>
  );
}
