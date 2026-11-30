import type { AgentProjectView } from '../shared/projects.ts';

export interface ProjectRouteDecision {
  project: AgentProjectView | null;
  candidateProjectIds: string[];
  outcome: 'matched' | 'ambiguous' | 'unmatched';
}

function normalize(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase().replace(/[\p{P}\p{S}\s]+/gu, ' ').trim();
}

function containsPhrase(text: string, phrase: string): boolean {
  const normalizedText = normalize(text);
  const normalizedPhrase = normalize(phrase);
  if (!normalizedPhrase || normalizedPhrase.length < 2) return false;
  return ` ${normalizedText} `.includes(` ${normalizedPhrase} `) || normalizedText.includes(normalizedPhrase);
}

export function routePromptToProject(prompt: string, projects: AgentProjectView[]): ProjectRouteDecision {
  const candidates = projects.filter(project => [project.name, ...project.routingKeywords]
    .some(phrase => containsPhrase(prompt, phrase)));
  if (candidates.length === 1) return { project: candidates[0]!, candidateProjectIds: [candidates[0]!.id], outcome: 'matched' };
  if (candidates.length > 1) return { project: null, candidateProjectIds: candidates.map(item => item.id), outcome: 'ambiguous' };
  return { project: null, candidateProjectIds: [], outcome: 'unmatched' };
}
