import type {
  Appointment,
  Client,
  Device,
  Invoice,
  Job,
  Material,
  MediaItem,
  Note,
  Payment,
  Reminder,
  VaultEntry,
  WorkSession,
} from '@stt/core';
import { createRepo } from './repo';

export const clientsRepo = createRepo<Client>('clients');
export const vaultRepo = createRepo<VaultEntry>('vault');
export const jobsRepo = createRepo<Job>('jobs');
export const appointmentsRepo = createRepo<Appointment>('appointments');
export const sessionsRepo = createRepo<WorkSession>('sessions');
export const notesRepo = createRepo<Note>('notes');
export const materialsRepo = createRepo<Material>('materials');
export const mediaRepo = createRepo<MediaItem>('media');
export const devicesRepo = createRepo<Device>('devices');
export const invoicesRepo = createRepo<Invoice>('invoices');
export const paymentsRepo = createRepo<Payment>('payments');
export const remindersRepo = createRepo<Reminder>('reminders');
