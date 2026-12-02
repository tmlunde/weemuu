const REDACTED = "[redacted]";

/**
 * Holds a secret so it can't be printed, logged or serialised by accident.
 * Only reveal() gives the value, and only code that sends it to its one
 * destination should call it.
 */
export class Secret {
  readonly #value: string;

  constructor(value: string) {
    this.#value = value;
  }

  reveal(): string {
    return this.#value;
  }

  toString(): string {
    return REDACTED;
  }

  toJSON(): string {
    return REDACTED;
  }

  [Symbol.for("nodejs.util.inspect.custom")](): string {
    return `Secret(${REDACTED})`;
  }
}
