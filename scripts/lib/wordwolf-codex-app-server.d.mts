export const model: 'gpt-6.2-sol';
export const effort: 'high';

type LimitWindow = {
  usedPercent: number;
  windowDurationMins: number;
  resetsAt: number;
};
type Limits = {
  ordinaryUsageAllowed: boolean | null;
  primary: LimitWindow | null;
  secondary: LimitWindow | null;
};

export class Codex {
  constructor(options?:{model?:string;isolated?:boolean});
  readonly model:string;
  setup(): Promise<{
    accountType: 'chatgpt';
    planType: string;
    model: string;
    effort: typeof effort;
    agent: string;
    limits: Limits;
  }>;
  limits(): Promise<Limits>;
  open(system: string): Promise<string>;
  replay(threadId:string,messages:{role:string;content:string}[]):Promise<void>;
  turn(threadId: string, text: string, schema?: Record<string, unknown>): Promise<{
    response: string;
    cumulativeUsage?: Record<string, number>;
    latency_ms: number;
    turnStatus: string;
  }>;
  closeThread(threadId: string): Promise<void>;
  close(): void;
}
