import { App, Modal } from "obsidian";
import { getT } from "../i18n";

export interface ToolConfirmRequest {
  toolName: string;
  path: string;
  preview?: string;
  danger?: boolean;
}

export class ToolConfirmModal extends Modal {
  private resolved = false;
  private resolveFn: (v: boolean) => void = () => {};
  private req: ToolConfirmRequest;
  private signal?: AbortSignal;
  private onAbort = () => this.close();

  static confirm(app: App, req: ToolConfirmRequest, signal?: AbortSignal): Promise<boolean> {
    return new Promise((resolve) => {
      const m = new ToolConfirmModal(app, req, signal);
      m.resolveFn = resolve;
      m.open();
    });
  }

  constructor(app: App, req: ToolConfirmRequest, signal?: AbortSignal) {
    super(app);
    this.req = req;
    this.signal = signal;
  }

  onOpen(): void {
    const t = getT();
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: t.toolConfirmTitle(this.req.toolName) });
    contentEl.createEl("code", { text: this.req.path, cls: "yagpt-tool-confirm-path" });
    if (this.req.danger) {
      contentEl.createEl("p", { text: t.toolConfirmDeleteWarning, cls: "yagpt-tool-danger-text" });
    }
    if (this.req.preview) {
      contentEl.createEl("pre", { text: this.req.preview.slice(0, 1500), cls: "yagpt-tool-preview" });
    }
    const approve = contentEl.createEl("button", { text: t.toolConfirmApprove, cls: "yagpt-tool-confirm-btn mod-cta" });
    const deny = contentEl.createEl("button", { text: t.toolConfirmDeny, cls: "yagpt-tool-confirm-btn" });
    approve.addEventListener("click", () => { this.resolved = true; this.resolveFn(true); this.close(); });
    deny.addEventListener("click", () => { this.resolved = true; this.resolveFn(false); this.close(); });
    if (this.signal) {
      if (this.signal.aborted) { this.close(); return; }
      this.signal.addEventListener("abort", this.onAbort);
    }
  }

  onClose(): void {
    this.signal?.removeEventListener("abort", this.onAbort);
    if (!this.resolved) { this.resolved = true; this.resolveFn(false); }
    this.contentEl.empty();
  }
}
