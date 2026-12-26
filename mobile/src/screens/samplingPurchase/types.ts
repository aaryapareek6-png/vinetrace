import { PurchaseDecision } from '../../lib/types';

export interface SamplingPurchaseDraft {
  representativeName: string;
  registrationNumber: string;
  decision: PurchaseDecision | '';
  decisionReason: string;
  ratePerKg: string;
}

export function emptySamplingPurchaseDraft(): SamplingPurchaseDraft {
  return {
    representativeName: '',
    registrationNumber: '',
        decision: '',
    decisionReason: '',
    ratePerKg: '',
  };
}
