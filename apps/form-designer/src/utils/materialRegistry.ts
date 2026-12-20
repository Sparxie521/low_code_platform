import type { FormMaterial, MaterialDragItem, MaterialNode } from '../types/designer';
import { DEFAULT_MATERIALS } from '../store/designerSlice';

/** 物料注册表 */
class MaterialRegistry {
  private materials: Map<string, FormMaterial> = new Map();
  private listeners = new Set<() => void>();
  private snapshotVersion = 0;

  constructor() {
    // 注册默认物料
    for (const m of DEFAULT_MATERIALS) {
      this.register(m);
    }
  }

  /** 订阅注册表变更（供 useSyncExternalStore 使用） */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): number => this.snapshotVersion;

  private notify() {
    this.snapshotVersion += 1;
    for (const listener of this.listeners) listener();
  }

  /**
   * 注册物料
   * @throws 相同 type + version 重复注册时报错
   */
  register(material: FormMaterial): void {
    const key = this.getKey(material.type, material.version);
    if (this.materials.has(key)) {
      throw new Error(
        `物料注册冲突: type="${material.type}" version="${material.version ?? 'default'}" 已存在。请修改 type 或 version。`,
      );
    }
    this.materials.set(key, material);
    this.notify();
  }

  /** 注销物料 */
  unregister(type: string, version?: string): boolean {
    const deleted = this.materials.delete(this.getKey(type, version));
    if (deleted) this.notify();
    return deleted;
  }

  /**
   * 获取物料。
   * - 指定 version 时精确匹配 type@version；
   * - 未指定 version 时先找无版本注册，再退回该 type 下最近注册的版本化插件
   *   （R19/RT-04：带 version 注册的插件也要能被预览/属性面板按 type 查到）。
   */
  get(type: string, version?: string): FormMaterial | undefined {
    if (version) return this.materials.get(this.getKey(type, version));
    const exact = this.materials.get(type);
    if (exact) return exact;
    let fallback: FormMaterial | undefined;
    for (const material of this.materials.values()) {
      if (material.type === type) fallback = material;
    }
    return fallback;
  }

  /** 获取所有已注册物料 */
  getAll(): FormMaterial[] {
    return Array.from(this.materials.values());
  }

  /** 检查物料是否已注册 */
  has(type: string, version?: string): boolean {
    return this.materials.has(this.getKey(type, version));
  }

  /** 获取物料 key */
  private getKey(type: string, version?: string): string {
    return version ? `${type}@${version}` : type;
  }
}

export const materialRegistry = new MaterialRegistry();

export function createMaterialNode(material: MaterialDragItem): MaterialNode {
  const id = `${material.type}_${Date.now()}`;
  return {
    id,
    name: id,
    type: material.type,
    label: material.title,
    props: structuredClone(material.defaultProps),
  };
}
