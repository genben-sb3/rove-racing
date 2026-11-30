export interface GameApi {
  readonly state: string;
  dispose(): void;
  [key: string]: unknown;
}
export function createGame(container: HTMLElement): GameApi;
