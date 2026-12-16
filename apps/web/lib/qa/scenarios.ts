/**
 * Полный набор E2E-сценариев из TEST_PLAN_MY_MUSE.md (49 шагов с ~190 проверками).
 */
import type { QaStep } from './types';
import { smokeSteps } from './steps/smoke';
import { guestSteps } from './steps/guest';
import { modelSteps } from './steps/model';
import { adminSteps } from './steps/admin';
import { negativeSteps } from './steps/negative';

export const QA_STEPS: QaStep[] = [
  ...smokeSteps,
  ...guestSteps,
  ...modelSteps,
  ...adminSteps,
  ...negativeSteps,
];

export const QA_STEPS_BY_ID = new Map(QA_STEPS.map((s) => [s.id, s]));
