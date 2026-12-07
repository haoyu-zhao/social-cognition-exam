import config from '../../configs/wordwolf-associative-v1.json';
import {parseDescription, revealsWord} from './protocol';

const lexicalUnit = /^[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*$/u;
const clauseWord = /^(?:is|are|am|be|was|were|has|have|had|means|meaning)$/iu;
const clausePrefix = /^(?:it|he|she|they|we|you|i|this|that)$/iu;
const definitionFrame = /^(?:made (?:of|from)|used (?:by|for|to)|part of|kind of|type of)$/iu;
const plainVerb = /^(?:fly|fall|swim|run|walk|sing|drink|eat|sleep|grow|float|melt|burn|shine|cry|bark|meow|bleed|die)$/iu;
const finiteVerb = /^(?:flies|falls|swims|runs|walks|sings|drinks|eats|works|sleeps|happens|grows|floats|melts|burns|shines|cries|barks|meows|bleeds|dies)$/iu;

export function associationWords(text:string){
  return text.normalize('NFKC').trim().split(/[ \p{Zs}\p{Pd}]+/u);
}

export function parseAssociation(raw:string,privateWord:string){
  const clue=parseDescription(raw,privateWord);
  const normalized=clue.normalize('NFKC');
  const words=associationWords(normalized);
  const range=config.communication;
  if(words.length<range.min_clue_words||words.length>range.max_clue_words||words.some(word=>!lexicalUnit.test(word))){
    throw Error('A clue must be one or two lexical words, without sentence punctuation');
  }
  if(revealsWord(normalized,privateWord))throw Error('Clue directly names the assigned word');
  if(words.length===2&&(words.some(word=>clauseWord.test(word))||clausePrefix.test(words[0])||
    definitionFrame.test(words.join(' '))||finiteVerb.test(words[1])||(/s$/iu.test(words[0])&&plainVerb.test(words[1])))){
    throw Error('A clause or definition frame is not an associative clue');
  }
  return clue;
}
