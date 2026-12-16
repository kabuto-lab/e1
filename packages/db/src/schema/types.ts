/**
 * Type exports - все типы для использования в коде
 */

import type {
  User,
  NewUser,
} from './users';

import type {
  ClientProfile,
  NewClientProfile,
} from './client-profiles';

import type {
  ModelProfile,
  NewModelProfile,
} from './model-profiles';

import type {
  Blacklist,
  NewBlacklist,
} from './blacklists';

import type {
  MediaFile,
  NewMediaFile,
} from './media';

import type {
  Session,
  NewSession,
} from './sessions';

// Enums
export type UserRole = 'admin' | 'manager' | 'moderator' | 'model' | 'client';
export type UserStatus = 'active' | 'suspended' | 'pending_verification' | 'blacklisted';
export type VipTier = 'standard' | 'silver' | 'gold' | 'platinum';
export type Psychotype = 'dominant' | 'intellectual' | 'playful' | 'romantic' | 'adventurous' | 'light';
export type VerificationStatus = 'pending' | 'video_required' | 'document_required' | 'verified' | 'rejected';
export type AvailabilityStatus = 'offline' | 'online' | 'in_shift' | 'busy';
export type BlacklistReason = 'fake_photos' | 'client_complaints' | 'fraud' | 'no_show' | 'video_fake' | 'non_payment' | 'rudeness' | 'pressure';
export type FileType = 'photo' | 'video' | 'document';
export type LocationType = 'incall' | 'outcall' | 'travel' | 'hotel' | 'dacha';

// Complex types
export type PhysicalAttributes = {
  age?: number;
  height?: number;
  weight?: number;
  bustSize?: number;
  bustType?: 'natural' | 'silicone';
  bodyType?: 'slim' | 'normal' | 'curvy' | 'bbw' | 'pear' | 'fit';
  temperament?: 'gentle' | 'active' | 'adaptable';
  sexuality?: 'active' | 'passive' | 'universal';
};

export type ClientPreferences = {
  languages?: string[];
  ageRange?: [number, number];
  physicalTypes?: string[];
  temperament?: string;
};

export type StateHistoryEntry = {
  fromStatus: string;
  toStatus: string;
  triggeredBy: string;
  timestamp: string;
  reason?: string;
};

// Export all entity types
export type {
  User,
  NewUser,
  ClientProfile,
  NewClientProfile,
  ModelProfile,
  NewModelProfile,
  Blacklist,
  NewBlacklist,
  MediaFile,
  NewMediaFile,
  Session,
  NewSession,
};
