export type PersistenceHealth = 'up' | 'down';

export type PersistencePort = {
  health(): Promise<PersistenceHealth>;
};
