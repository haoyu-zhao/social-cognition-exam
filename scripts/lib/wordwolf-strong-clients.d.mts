import type {ChatMessage} from '../../src/core/api';
import type {CallRecord} from '../../src/wordwolf/protocol';
import type {Codex} from './wordwolf-codex-app-server.mjs';

type Outcome=Partial<CallRecord>&{subscription_usage?:unknown};
export function claudeAccount():Promise<{
  version:string;subscription:string;plan:string;model:string;effort:string;
}>;
export function claudeClue(messages:ChatMessage[],schema:Record<string,unknown>):Promise<Outcome>;
export function claudeResponse(messages:ChatMessage[],schema:Record<string,unknown>,model:string):Promise<Outcome>;
export function codexClient(model:string):Codex;
export function codexResponse(client:Codex,messages:ChatMessage[],schema:Record<string,unknown>):Promise<Outcome>;
