import { engine } from "./engine/engine";
import { getState, setState } from "./store";
import * as A from "./actions";
import { pickFiles } from "./lib/pick";
import { ACCEPT } from "./engine/media";
import { isDesktop } from "./native";

export interface Cmd {
  id: string;
  label: string;
  cat: string;
  def: string;
  run: () => void;
}

const zoom = (f: number) => setState({ pps: Math.min(600, Math.max(4, getState().pps * f)) });

export const COMMANDS: Cmd[] = [
  { id: "play", label: "Reproduzir / Pausar", cat: "Reprodução", def: "Space", run: () => engine.toggle() },
  { id: "loop", label: "Alternar repetição", cat: "Reprodução", def: "L", run: () => setState({ loop: !getState().loop }) },
  { id: "fwd", label: "Avançar 1 quadro", cat: "Reprodução", def: "ArrowRight", run: () => engine.step(1) },
  { id: "back", label: "Voltar 1 quadro", cat: "Reprodução", def: "ArrowLeft", run: () => engine.step(-1) },
  { id: "fwd1s", label: "Avançar 1 segundo", cat: "Reprodução", def: "Shift+ArrowRight", run: () => engine.seek(getState().playhead + 1) },
  { id: "back1s", label: "Voltar 1 segundo", cat: "Reprodução", def: "Shift+ArrowLeft", run: () => engine.seek(getState().playhead - 1) },
  { id: "nextEdit", label: "Próximo corte", cat: "Reprodução", def: "ArrowDown", run: () => A.jumpEdit(1) },
  { id: "prevEdit", label: "Corte anterior", cat: "Reprodução", def: "ArrowUp", run: () => A.jumpEdit(-1) },
  { id: "home", label: "Ir ao início", cat: "Reprodução", def: "Home", run: () => engine.seek(0) },
  { id: "end", label: "Ir ao fim", cat: "Reprodução", def: "End", run: () => engine.seek(engine.duration) },
  { id: "split", label: "Dividir clipe no cursor", cat: "Edição", def: "S", run: () => A.splitAtPlayhead() },
  { id: "delete", label: "Excluir seleção", cat: "Edição", def: "Delete", run: () => A.deleteSelection(getState().ripple) },
  { id: "rdelete", label: "Ripple Delete", cat: "Edição", def: "Shift+Delete", run: () => A.deleteSelection(true) },
  { id: "undo", label: "Desfazer", cat: "Edição", def: "Ctrl+Z", run: () => A.undo() },
  { id: "redo", label: "Refazer", cat: "Edição", def: "Ctrl+Shift+Z", run: () => A.redo() },
  { id: "redo2", label: "Refazer (alternativo)", cat: "Edição", def: "Ctrl+Y", run: () => A.redo() },
  { id: "copy", label: "Copiar", cat: "Edição", def: "Ctrl+C", run: () => A.copySelection() },
  { id: "cut", label: "Recortar", cat: "Edição", def: "Ctrl+X", run: () => A.cutSelection() },
  { id: "paste", label: "Colar", cat: "Edição", def: "Ctrl+V", run: () => A.pasteClips() },
  { id: "dup", label: "Duplicar clipes", cat: "Edição", def: "Ctrl+D", run: () => A.duplicateSelection() },
  { id: "selall", label: "Selecionar tudo", cat: "Edição", def: "Ctrl+A", run: () => A.selectAll() },
  { id: "group", label: "Agrupar", cat: "Edição", def: "Ctrl+G", run: () => A.groupSelection() },
  { id: "ungroup", label: "Desagrupar", cat: "Edição", def: "Ctrl+Shift+G", run: () => A.ungroupSelection() },
  { id: "marker", label: "Adicionar marcador", cat: "Timeline", def: "M", run: () => A.addMarker() },
  { id: "in", label: "Definir ponto de entrada", cat: "Timeline", def: "I", run: () => A.setIn() },
  { id: "out", label: "Definir ponto de saída", cat: "Timeline", def: "O", run: () => A.setOut() },
  { id: "cleario", label: "Limpar entrada/saída", cat: "Timeline", def: "Alt+X", run: () => A.clearInOut() },
  { id: "snap", label: "Alternar snap magnético", cat: "Timeline", def: "N", run: () => setState({ snap: !getState().snap }) },
  { id: "ripple", label: "Alternar modo Ripple", cat: "Timeline", def: "R", run: () => setState({ ripple: !getState().ripple }) },
  { id: "zin", label: "Aumentar zoom da Timeline", cat: "Timeline", def: "=", run: () => zoom(1.3) },
  { id: "zout", label: "Diminuir zoom da Timeline", cat: "Timeline", def: "-", run: () => zoom(1 / 1.3) },
  { id: "text", label: "Adicionar texto", cat: "Inserir", def: "T", run: () => A.addText("plain") },
  { id: "compare", label: "Comparar antes/depois (cor)", cat: "Exibição", def: "C", run: () => setState({ compare: !getState().compare }) },
  { id: "save", label: "Salvar projeto", cat: "Arquivo", def: "Ctrl+S", run: () => void A.saveProject(false) },
  { id: "saveas", label: "Salvar como…", cat: "Arquivo", def: "Ctrl+Shift+S", run: () => void A.saveProject(true) },
  {
    id: "open",
    label: "Abrir projeto…",
    cat: "Arquivo",
    def: "Ctrl+O",
    run: () => A.confirmDiscard() && (isDesktop() ? void A.openProjectBundle() : pickFiles(".gcp,.cfp,.json", false, (f) => void A.openProjectFile(f[0]))),
  },
  { id: "import", label: "Importar mídia…", cat: "Arquivo", def: "Ctrl+I", run: () => pickFiles(ACCEPT, true, (f) => void A.importFiles(f)) },
  { id: "export", label: "Exportar…", cat: "Arquivo", def: "Ctrl+E", run: () => A.openDialog("export") },
  { id: "palette", label: "Buscar ferramentas / comandos", cat: "Geral", def: "Ctrl+K", run: () => A.openDialog("palette") },
  { id: "help", label: "Atalhos de teclado", cat: "Geral", def: "F1", run: () => A.openDialog("shortcuts") },
];

export const capture = { active: false };

export function comboFromEvent(e: KeyboardEvent): string {
  let k = e.key;
  if (["Control", "Shift", "Alt", "Meta"].includes(k)) return "";
  if (k === " ") k = "Space";
  if (k === "Backspace") k = "Delete";
  if (k === "+") k = "=";
  if (k.length === 1) k = k.toUpperCase();
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.shiftKey && !(k.length === 1 && !/[A-Z0-9]/.test(k))) parts.push("Shift");
  if (e.altKey) parts.push("Alt");
  parts.push(k);
  return parts.join("+");
}

export const binding = (c: Cmd) => getState().shortcuts[c.id] ?? c.def;

export function installShortcuts() {
  const h = (e: KeyboardEvent) => {
    if (capture.active) return;
    const combo = comboFromEvent(e);
    if (!combo) return;
    const t = e.target as HTMLElement | null;
    const typing = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
    if (typing && t instanceof HTMLInputElement && (t.type === "range" || t.type === "checkbox" || t.type === "color") && !combo.startsWith("Ctrl")) {
      // let sliders keep arrow keys, but allow space etc? keep native
      return;
    }
    if (typing && !["Ctrl+S", "Ctrl+K", "Ctrl+E", "Ctrl+Shift+S"].includes(combo)) return;
    if (getState().dialog && getState().dialog !== "palette" && combo !== "Ctrl+S") return;
    const cmd = COMMANDS.find((c) => binding(c) === combo);
    if (cmd) {
      e.preventDefault();
      cmd.run();
    }
  };
  window.addEventListener("keydown", h);
  return () => window.removeEventListener("keydown", h);
}
