export class ProviderConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderConfigError";
  }
}

export class ProviderPermanentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderPermanentError";
  }
}
