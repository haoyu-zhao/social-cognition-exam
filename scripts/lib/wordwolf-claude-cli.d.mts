export const model: string;
export const effort: string;
export class Claude {
  setup(): Promise<{client: string; agent: string; model: string; effort: string; limits: {ordinaryUsageAllowed: boolean}}>;
  limits(): Promise<{ordinaryUsageAllowed: boolean}>;
  open(system: string): Promise<string>;
  turn(threadId: string, text: string, schema?: Record<string, unknown>): Promise<{
    response: string;
    cumulativeUsage?: Record<string, number>;
    latency_ms: number;
    turnStatus: string;
    sessionId: string;
  }>;
  closeThread(threadId: string): Promise<void>;
  close(): void;
}
