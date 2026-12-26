import type { Discipline, Race } from '@mynextrace/pipeline';

export const GITHUB_REPO_URL = 'https://github.com/ericmakcfu/mynextrace';

export const RELEASES_URL = `${GITHUB_REPO_URL}/releases`;

export const SUBMIT_RACE_URL = `${GITHUB_REPO_URL}/issues/new?template=race_submission.yml`;

export const DOCS_SOURCES_URL = `${GITHUB_REPO_URL}/blob/main/docs/sources.md`;

export const CONTRIBUTING_URL = `${GITHUB_REPO_URL}/blob/main/CONTRIBUTING.md`;

const DISCIPLINE_ISSUE_LABELS: Record<Discipline, string> = {
  road: 'Road Running',
  trail: 'Trail Running',
  hyrox: 'HYROX',
};

function formatIssueRaceName(race: Race): string {
  const zhName = race.name['zh-HK'];
  if (zhName !== undefined && zhName !== race.name.en) {
    return `${race.name.en} / ${zhName}`;
  }
  return race.name.en;
}

function formatIssueDateLocation(race: Race): string {
  const dates =
    race.endDate !== undefined && race.endDate !== race.startDate
      ? `${race.startDate} to ${race.endDate}`
      : race.startDate;
  return `${dates}, ${race.city.en}`;
}

export function buildCorrectionIssueUrl(race: Race): string {
  const params = new URLSearchParams();
  params.set('template', 'race_submission.yml');
  params.set('title', `[Race]: ${race.name.en}`);
  params.set('race-name', formatIssueRaceName(race));
  params.set('discipline', DISCIPLINE_ISSUE_LABELS[race.discipline]);
  params.set('date-location', formatIssueDateLocation(race));
  params.set('official-url', race.officialUrl);
  return `${GITHUB_REPO_URL}/issues/new?${params.toString()}`;
}
