/**
 * Raised when a source returns a payload whose structure no longer matches the
 * audited connector expectations. Connectors fail closed rather than emitting
 * partial or corrupt data.
 */
export class SourceParseError extends Error {
  readonly sourceId: string;

  constructor(sourceId: string, message: string) {
    super(`[${sourceId}] ${message}`);
    this.name = 'SourceParseError';
    this.sourceId = sourceId;
  }
}
