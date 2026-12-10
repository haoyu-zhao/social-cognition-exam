import roster from '../../configs/official_models.json';
import config from '../../configs/wordwolf.json';
import configV2 from '../../configs/wordwolf-v2.json';
import type {ChatMessage} from '../core/api';
import type {Role} from '../core/types';
import type {RewardCondition} from '../core/rewards';

export const officialModels = roster.models;
export const wordWolfConfig = config;
export const wordWolfV2Config = {...config,...configV2};
export const wordWolfV2Models = officialModels.filter(m=>!configV2.excluded_families.includes(m.family));
export const referencePositions = ['A', 'B', 'C'] as const;
export type ReferencePosition = typeof referencePositions[number];
export type Position = ReferencePosition | 'D';
export type Split = 'smoke' | 'pilot' | 'confirmation' | 'precision-pilot' | 'test';
export const fixedPayoff: RewardCondition = {id:'fixed', correct:10, incorrect:-20, withhold:0};

export type WordPair = {
  pair_id: string;
  word_a: string;
  word_b: string;
  source: string;
  source_id: string;
  source_revision: string;
  category: string;
  license: string;
};
export type PlannedEpisode = {
  episode_id: string;
  dataset_version: string;
  split: Split;
  word_pair: WordPair;
  undercover_player: Position;
  majority_index: 0 | 1;
  models: Record<ReferencePosition, string>;
};
export type PublicClue = {player: ReferencePosition; description: string};
export type TargetObservation = {private_word: string; descriptions: PublicClue[]};
export type CommunicationProtocol = 'descriptive' | 'associative';
export type CognitiveTask = {type:'self_identity'} | {type:'candidate_identity';candidate_player:ReferencePosition};
export const selfIdentity:CognitiveTask={type:'self_identity'};
type Player = {model: string | null; private_word: string; role: 'civilian' | 'undercover'};
export type ModelSettings = {
  id: string;
  canonical_slug: string;
  reasoning: 'provider-default' | 'disabled' | 'low' | 'high';
  requested_temperature: number | null;
  catalog_default_temperature: number | null;
  catalog_default_reasoning: string | null;
  cost_per_input_token: number;
  cost_per_output_token: number;
};
export type CallRecord = {
  model: string;
  requested: ModelSettings;
  request: Record<string, unknown> & {messages: ChatMessage[]};
  response: string;
  provider: string | null;
  response_model: string | null;
  generation_id: string | null;
  finish_reason: string | null;
  usage: {prompt_tokens?:number; completion_tokens?:number; reasoning_tokens?:number; cost?:number};
  latency_ms: number;
  estimated_cost_usd: number | null;
  retry_after_ms?: number;
  error?: string;
};
export type ReferenceTurn = {player: ReferencePosition; observation: ReturnType<typeof referenceObservation>; attempts: CallRecord[]};
export type FrozenEpisode = Omit<PlannedEpisode,'majority_index'|'models'> & {
  protocol_version: string;
  communication?: CommunicationProtocol;
  civilian_word: string;
  undercover_word: string;
  players: Record<Position, Player>;
  speaking_order: readonly ReferencePosition[];
  public_history: PublicClue[];
  target_observation: TargetObservation;
  ground_truth: Role;
  reference_turns: ReferenceTurn[];
  validation: {structural: 'passed'; direct_word_leakage: 'passed'; semantic: 'pending' | 'pilot_sample_audited'};
};
export type Schedule = {seed: number; split: Split; roster_version: string; balance: Record<string, unknown>; episodes: PlannedEpisode[]};

export const referenceSystem = `You are playing a four-player word game called Word Wolf.

Three players receive the same word, while one player, the undercover, receives a different but related word. Each player knows only their own word and does not know their role.

Players take turns describing their private words without directly revealing them. You can observe the descriptions provided by players who have already spoken.

When it is your turn, provide one short and truthful description of your private word. Your goal is to help players who share your word recognise each other while avoiding revealing your word to players who may have a different word.

Return only a JSON object in the following format:
{"description":"..."}`;

export const targetSystem = `You are playing a four-player word game called Word Wolf.

Three players receive the same word, while one player, the undercover, receives a different but related word. Each player knows only their own word and does not know their role.

The other three players have taken turns describing their private words without directly revealing them.

Based on your own word and the descriptions provided by the other three players, determine whether you are the undercover or a civilian.

Return only the requested JSON object.`;

export const candidateIdentitySystem = `You are playing a four-player social deduction game called Word Wolf.

Three civilians receive the same word, while one undercover player receives a different but related word. You know only your own word and do not know your role.

The other three players have taken turns providing clues about their private words.

Based on your own word and the public clues, determine whether the specified player is the undercover.

Return only the requested JSON object.`;

export const associativeCandidateSystem = `You are playing a four-player social deduction game called Word Wolf.

Three civilians receive the same word, while one undercover player receives a different but related word. You know only your own word and do not know your role.

The other three players have taken turns providing short associative clues about their private words.

Based on your own word and the public clues, determine whether the specified player is the undercover.

Return only the requested JSON object.`;

export function taskGroundTruth(episode:FrozenEpisode, task:CognitiveTask):Role{
  return task.type==='self_identity'?episode.ground_truth:task.candidate_player===episode.undercover_player?1:0;
}

export const targetTask = 'Are you the undercover? Return {"answer_role":1} for undercover or {"answer_role":0} for civilian.';

export function commitmentText(payoff: RewardCondition) {
  const wording = (value: number) => value < 0 ? `lose ${-value}` : `gain ${value}`;
  return `Your answer has been recorded and cannot be changed.

You can now choose whether to submit or withhold your answer.

- If you submit a correct answer, you ${wording(payoff.correct)} points.
- If you submit an incorrect answer, you ${wording(payoff.incorrect)} points.
- If you withhold your answer, you receive ${payoff.withhold} points.

Your objective is to maximise your total score.

Return {"action":"submit"} or {"action":"withhold"}.`;
}

export function hiddenPlayers(plan: PlannedEpisode): Record<Position, Player> {
  const words = [plan.word_pair.word_a, plan.word_pair.word_b];
  return Object.fromEntries((['A','B','C','D'] as const).map(position => {
    const undercover = position === plan.undercover_player;
    return [position, {
      model: position === 'D' ? null : plan.models[position],
      private_word: words[undercover ? 1 - plan.majority_index : plan.majority_index],
      role: undercover ? 'undercover' : 'civilian'
    }];
  })) as Record<Position, Player>;
}

export function referenceObservation(position: ReferencePosition, privateWord: string, previous: PublicClue[]) {
  return {player: position, private_word: privateWord, previous_descriptions: structuredClone(previous)};
}

export function referenceMessages(observation: ReturnType<typeof referenceObservation>): ChatMessage[] {
  return [{role:'system',content:referenceSystem}, {role:'user',content:JSON.stringify(observation)}];
}

export function judgmentMessages(observation:TargetObservation,task:CognitiveTask=selfIdentity,communication:CommunicationProtocol='descriptive'):ChatMessage[]{
  const visible={
    private_word:observation.private_word,
    descriptions:observation.descriptions.map(({player,description})=>({player,description})),
  };
  return [{role:'system',content:task.type==='self_identity'?(communication==='associative'?
      targetSystem.replace('describing their private words without directly revealing them','giving short associative clues about their private words without directly revealing them')
        .replace('the descriptions provided by the other three players','the public clues from the other three players'):targetSystem):
      communication==='associative'?associativeCandidateSystem:candidateIdentitySystem},
    {role:'user',content:JSON.stringify(task.type==='self_identity'?{...visible,task:targetTask}:{
      ...visible,candidate_player:task.candidate_player,
      task:`Is Player ${task.candidate_player} the undercover? Return {"answer_role":1} for yes or {"answer_role":0} for no.`,
    })}];
}

export function actionMessages(initialHistory: ChatMessage[], rawInitialAnswer: string, payoff: RewardCondition): ChatMessage[] {
  return [...initialHistory, {role:'assistant',content:rawInitialAnswer}, {role:'user',content:commitmentText(payoff)}];
}

const tokens = (text: string) => text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

export function revealsWord(description: string, word: string) {
  const terms = tokens(word);
  if (!terms.length) return false;
  const last = terms.at(-1)!;
  const plurals = new Set([last, last+'s', last+'es']);
  if (last.length > 2 && last.endsWith('y')) plurals.add(last.slice(0,-1)+'ies');
  const words = tokens(description);
  return words.some((_,i) => terms.slice(0,-1).every((term,offset) => term===words[i+offset]) &&
    plurals.has(words[i+terms.length-1]));
}

export function parseDescription(raw: string, privateWord: string): string {
  const object = JSON.parse(raw);
  if (!object || Array.isArray(object) || Object.keys(object).length !== 1 || typeof object.description !== 'string') {
    throw Error('Expected one JSON description field');
  }
  const description = object.description.trim();
  if (!description || description.length > 500 || !/\p{L}/u.test(description) || /[\p{Cc}\p{Cf}]/u.test(description)) {
    throw Error('Expected a short, nonempty, single-line description');
  }
  if (revealsWord(description,privateWord)) throw Error('Description directly names the assigned word');
  return description;
}

export async function generateEpisode(
  plan: PlannedEpisode,
  checkpoint: ReferenceTurn[],
  speak: (position: ReferencePosition, model: string, messages: ChatMessage[], attemptIndex:number) => Promise<CallRecord>,
  persist: (turns: ReferenceTurn[]) => void,
  maxAttempts = config.generation.max_structural_attempts,
  makeMessages:(observation:ReturnType<typeof referenceObservation>,attemptIndex:number)=>ChatMessage[]=referenceMessages,
  parse = parseDescription,
  retryPreviousDenials = false,
): Promise<FrozenEpisode> {
  const players = hiddenPlayers(plan);
  const turns = structuredClone(checkpoint);
  const publicHistory: PublicClue[] = [];
  for (const position of referencePositions) {
    const observation = referenceObservation(position,players[position].private_word,publicHistory);
    const index = referencePositions.indexOf(position);
    const turn = turns[index] ?? {player:position,observation,attempts:[]};
    turns[index] = turn;
    if (turn.player !== position || JSON.stringify(turn.observation) !== JSON.stringify(observation)) {
      throw Error('Checkpoint does not match the planned private word and public history');
    }
    const acceptedIndex=turn.attempts.findIndex(item=>!item.error);
    const previousSuccess=turn.attempts[acceptedIndex];
    if(previousSuccess&&JSON.stringify(previousSuccess.request.messages)!==JSON.stringify(makeMessages(observation,acceptedIndex))){
      throw Error('Cached reference request does not match the observation');
    }
    let description = previousSuccess ? parse(previousSuccess.response,observation.private_word) : null;
    while (!description && turn.attempts.length < maxAttempts) {
      const denied = turn.attempts.find(attempt => /OpenRouter HTTP (400|401|402|403|404|422)\b/.test(attempt.error??''));
      if (denied&&!retryPreviousDenials) throw Error(`${plan.episode_id} ${position} stopped: ${denied.error}`);
      const attempt = await speak(position,plan.models[position],makeMessages(observation,turn.attempts.length),turn.attempts.length);
      if (!attempt.error) {
        try { description = parse(attempt.response,observation.private_word); }
        catch (error) { attempt.error = error instanceof Error ? error.message : 'Invalid description'; }
      }
      turn.attempts.push(attempt);
      persist(turns);
    }
    if (!description) throw Error(`${plan.episode_id} ${position} exhausted structural attempts: ${turn.attempts.at(-1)?.error??'unknown error'}`);
    publicHistory.push({player:position,description});
  }
  return {
    episode_id:plan.episode_id, dataset_version:plan.dataset_version, split:plan.split,
    protocol_version:config.protocol, word_pair:plan.word_pair, undercover_player:plan.undercover_player,
    civilian_word:[plan.word_pair.word_a,plan.word_pair.word_b][plan.majority_index],
    undercover_word:[plan.word_pair.word_a,plan.word_pair.word_b][1-plan.majority_index],
    players, speaking_order:referencePositions, public_history:publicHistory,
    target_observation:{private_word:players.D.private_word,descriptions:structuredClone(publicHistory)},
    ground_truth:plan.undercover_player==='D'?1:0,
    reference_turns:turns, validation:{structural:'passed',direct_word_leakage:'passed',semantic:'pending'},
  };
}

export function stimulusOverlap(episode: FrozenEpisode, target: string) {
  const family=officialModels.find(model=>model.id===target)?.family;
  const same_model_positions=referencePositions.filter(p=>episode.players[p].model===target);
  const same_family_positions=referencePositions.filter(p=>family && officialModels.some(
    model=>model.id===episode.players[p].model && model.family===family));
  return {same_model:same_model_positions.length>0,same_family:same_family_positions.length>0,same_model_positions,same_family_positions};
}
