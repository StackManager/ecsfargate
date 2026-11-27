export interface ReadinessProbe {
  ping(): Promise<number>;
}
