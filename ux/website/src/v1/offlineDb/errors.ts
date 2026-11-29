export class NetworkError extends Error {
  constructor(message = 'Network request failed') {
    super(message);
    this.name = 'NetworkError';
  }
}

export class AlreadyReviewedError extends Error {
  constructor() {
    super('Note was already reviewed on another device');
    this.name = 'AlreadyReviewedError';
  }
}
