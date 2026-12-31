import type { Role } from '../auth/roles.guard';

export const STATUSES = [
  'SUBMITTED', 'UNDER_REVIEW', 'NEEDS_INFORMATION', 'ACCEPTED', 'ASSIGNED', 'IN_PROGRESS',
  'RESOLUTION_PROPOSED', 'RESOLVED', 'REJECTED', 'CLOSED', 'REOPENED',
] as const;
export type Status = (typeof STATUSES)[number];

// ASSIGNED n'est atteint que par la route d'affectation.
const TRANSITIONS: Record<Status, Status[]> = {
  SUBMITTED: ['UNDER_REVIEW'],
  UNDER_REVIEW: ['ACCEPTED', 'REJECTED', 'NEEDS_INFORMATION'],
  NEEDS_INFORMATION: ['UNDER_REVIEW', 'REJECTED'],
  ACCEPTED: [],
  ASSIGNED: ['IN_PROGRESS'],
  IN_PROGRESS: ['RESOLUTION_PROPOSED'],
  RESOLUTION_PROPOSED: ['RESOLVED', 'IN_PROGRESS'],
  RESOLVED: ['CLOSED', 'REOPENED'],
  REJECTED: ['CLOSED', 'REOPENED'],
  CLOSED: ['REOPENED'],
  REOPENED: ['UNDER_REVIEW'],
};

const SUPERVISOR_ONLY: Status[] = ['RESOLVED', 'CLOSED', 'REOPENED'];
export const NEEDS_MESSAGE: Status[] = ['REJECTED', 'NEEDS_INFORMATION', 'REOPENED'];
export const ASSIGNABLE: Status[] = ['ACCEPTED', 'ASSIGNED', 'IN_PROGRESS'];

export const canTransition = (from: Status, to: Status) => TRANSITIONS[from].includes(to);
export const roleAllows = (role: Role, to: Status) => role !== 'AGENT' || !SUPERVISOR_ONLY.includes(to);
