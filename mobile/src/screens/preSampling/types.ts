import { ExpectedProduceQuality, PlotGuardType, PreSamplingDecision } from '../../lib/types';
import { workNow } from '../../lib/clock';

export interface PreSamplingDraft {
  samplingDate: Date;
  surveyorName: string;
  directFarmerNameMr: string;
  plotGuardType: PlotGuardType | '';
  sugarReading: string;
  expectedQuality: ExpectedProduceQuality | '';
  localMarketPercentage: string;
  fixedSamplingDate: Date | null;
  decision: PreSamplingDecision | '';
  decisionNotes: string;
}

export function emptyPreSamplingDraft(): PreSamplingDraft {
  return {
    samplingDate: workNow(),
    surveyorName: '',
    directFarmerNameMr: '',
    plotGuardType: '',
    sugarReading: '',
    expectedQuality: '',
    localMarketPercentage: '',
    fixedSamplingDate: null,
    decision: '',
    decisionNotes: '',
  };
}
