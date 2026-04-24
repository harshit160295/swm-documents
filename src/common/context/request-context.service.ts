import { AsyncLocalStorage } from 'async_hooks';

export class RequestContext {
  private static als = new AsyncLocalStorage<Map<string, any>>();

  /**
   * Run inside ALS context.
   */
  static run(callback: () => void) {
    const store = new Map<string, any>();
    this.als.run(store, callback);
  }

  /**
   * Set value inside request context.
   */
  static set(key: string, value: any) {
    const store = this.als.getStore();
    if (store) {
      store.set(key, value);
    }
  }

  /**
   * Retrieve value from request context.
   */
  static get<T = any>(key: string): T | undefined {
    const store = this.als.getStore();
    return store ? store.get(key) : undefined;
  }
}
