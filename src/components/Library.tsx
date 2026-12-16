import { useMemo, useState } from "react";
import { AlertTriangle, FilePlus2, Film, FolderPlus, Image as ImageIcon, Music, Plus, RefreshCw, Search, Star, Trash2, Layers } from "lucide-react";
import { useStore } from "../store";
import * as A from "../actions";
import { ACCEPT } from "../engine/media";
import { pickFiles } from "../lib/pick";
import { fmtBytes, fmtShort } from "../lib/util";
import { Btn, Empty, Select } from "./ui";
import { cn } from "../utils/cn";
import type { MediaItem } from "../types";

const TAGS: { id: string; label: string; color: string }[] = [
  { id: "", label: "Sem etiqueta", color: "transparent" },
  { id: "red", label: "Vermelho", color: "#ef4444" },
  { id: "orange", label: "Laranja", color: "#f59e0b" },
  { id: "green", label: "Verde", color: "#22c55e" },
  { id: "blue", label: "Azul", color: "#3b82f6" },
  { id: "purple", label: "Roxo", color: "#a855f7" },
];
const tagColor = (t: string) => TAGS.find((x) => x.id === t)?.color ?? "transparent";

const KindIcon = ({ k, size = 14 }: { k: MediaItem["kind"]; size?: number }) =>
  k === "video" ? <Film size={size} /> : k === "audio" ? <Music size={size} /> : <ImageIcon size={size} />;

export function Library() {
  const media = useStore((s) => s.media);
  const clips = useStore((s) => s.project.clips);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "video" | "image" | "audio" | "fav">("all");
  const [folder, setFolder] = useState("__all");
  const [extraFolders, setExtraFolders] = useState<string[]>([]);
  const [sel, setSel] = useState<string | null>(null);

  const folders = useMemo(() => [...new Set([...extraFolders, ...media.map((m) => m.folder).filter(Boolean)])].sort(), [media, extraFolders]);
  const list = media.filter(
    (m) =>
      (filter === "all" || (filter === "fav" ? m.favorite : m.kind === filter)) &&
      (folder === "__all" || m.folder === (folder === "__root" ? "" : folder)) &&
      m.name.toLowerCase().includes(q.toLowerCase()),
  );
  const cur = media.find((m) => m.id === sel);
  const missing = media.filter((m) => m.missing).length;
  const usage = (id: string) => clips.filter((c) => c.mediaId === id).length;

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-1 border-b border-line p-2">
        <Btn variant="primary" onClick={() => pickFiles(ACCEPT, true, (f) => void A.importFiles(f))} title="Importar vídeos, imagens, áudios, legendas (.srt/.vtt) e LUTs (.cube)">
          <FilePlus2 size={14} /> Importar
        </Btn>
        <Btn variant="solid" onClick={() => pickFiles("image/*", true, (f) => void A.importImageSequence(f))} title="Selecione imagens numeradas (img001.png, img002.png…) para inseri-las como sequência">
          <Layers size={14} /> Sequência
        </Btn>
        <Btn
          variant="solid"
          title="Criar pasta"
          onClick={() => {
            const n = prompt("Nome da nova pasta:");
            if (n && n.trim()) {
              setExtraFolders([...extraFolders, n.trim()]);
              setFolder(n.trim());
            }
          }}
        >
          <FolderPlus size={14} />
        </Btn>
      </div>
      <div className="space-y-1.5 border-b border-line p-2">
        <div className="flex items-center gap-1.5 rounded border border-line bg-bg2 px-2 focus-within:border-acc">
          <Search size={13} className="text-mut" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pesquisar arquivos…" className="w-full bg-transparent py-1.5 text-[12px] outline-none" />
        </div>
        <div className="flex items-center gap-1">
          <Select
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "Todos os tipos" },
              { value: "video", label: "Vídeos" },
              { value: "image", label: "Imagens" },
              { value: "audio", label: "Áudios" },
              { value: "fav", label: "★ Favoritos" },
            ]}
            className="flex-1"
          />
          <Select
            value={folder}
            onChange={setFolder}
            options={[{ value: "__all", label: "Todas as pastas" }, { value: "__root", label: "(sem pasta)" }, ...folders.map((f) => ({ value: f, label: "📁 " + f }))]}
            className="flex-1"
          />
        </div>
      </div>
      {missing > 0 && (
        <div className="flex items-center gap-2 border-b border-bad/30 bg-bad/10 px-3 py-1.5 text-[11px] text-bad">
          <AlertTriangle size={14} /> {missing} mídia(s) ausente(s). Importe os arquivos novamente ou use “Substituir”.
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto p-2">
        {media.length === 0 ? (
          <Empty>
            <div>
              <Film className="mx-auto mb-2 text-mut" />
              Arraste arquivos para cá ou clique em <b>Importar</b>.
              <div className="mt-1 text-[11px]">MP4, WebM, MOV, MKV, MP3, WAV, AAC, PNG, JPG, GIF, SRT…</div>
              <div className="mt-1 text-[11px] opacity-70">A leitura de codecs depende do navegador.</div>
            </div>
          </Empty>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {list.map((m) => (
              <div
                key={m.id}
                draggable={!m.missing}
                onDragStart={(e) => {
                  e.dataTransfer.setData("application/x-media", m.id);
                  e.dataTransfer.effectAllowed = "copy";
                }}
                onClick={() => setSel(m.id)}
                onDoubleClick={() => A.addMediaClip(m.id)}
                title={`${m.name}\nDuplo clique: adicionar à timeline • Arraste para uma faixa`}
                className={cn("group relative cursor-pointer overflow-hidden rounded-lg border bg-bg2 transition", sel === m.id ? "border-acc ring-1 ring-acc" : "border-line hover:border-mut")}
              >
                <div className="relative flex aspect-video items-center justify-center bg-black/40">
                  {m.thumb ? <img src={m.thumb} alt="" className="h-full w-full object-cover" draggable={false} /> : <KindIcon k={m.kind} size={26} />}
                  {m.kind === "audio" && <Music className="absolute text-acc2" size={26} />}
                  {m.missing && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/70 text-[10px] font-semibold text-bad">
                      <AlertTriangle size={14} className="mr-1" /> AUSENTE
                    </div>
                  )}
                  <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1 text-[10px] text-white">{m.kind === "image" ? "IMG" : fmtShort(m.duration)}</span>
                  <button
                    className="absolute left-1 top-1 rounded bg-black/50 p-0.5 opacity-0 group-hover:opacity-100"
                    onClick={(e) => {
                      e.stopPropagation();
                      A.updateMedia(m.id, { favorite: !m.favorite });
                    }}
                    title="Favorito"
                  >
                    <Star size={12} className={m.favorite ? "fill-yellow-400 text-yellow-400" : "text-white"} />
                  </button>
                  {m.favorite && <Star size={12} className="absolute left-1 top-1 fill-yellow-400 text-yellow-400 group-hover:hidden" />}
                  {m.tag && <span className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full" style={{ background: tagColor(m.tag) }} />}
                </div>
                <div className="truncate px-1.5 py-1 text-[11px]">{m.name}</div>
              </div>
            ))}
          </div>
        )}
      </div>
      {cur && (
        <div className="max-h-[48%] shrink-0 overflow-auto border-t border-line bg-bg1 p-2">
          <div className="mb-2 overflow-hidden rounded-lg bg-black">
            {cur.missing || !cur.url ? (
              <div className="flex h-24 items-center justify-center text-[12px] text-bad">Arquivo ausente</div>
            ) : cur.kind === "video" ? (
              <video key={cur.url} src={cur.url} controls className="max-h-40 w-full" />
            ) : cur.kind === "audio" ? (
              <audio key={cur.url} src={cur.url} controls className="w-full" />
            ) : (
              <img src={cur.url} alt="" className="max-h-40 w-full object-contain" />
            )}
          </div>
          <div className="truncate text-[12px] font-medium" title={cur.name}>
            {cur.name}
          </div>
          <div className="mb-2 grid grid-cols-2 gap-x-2 text-[11px] text-mut">
            <span>Tipo: {cur.kind}</span>
            <span>Tamanho: {fmtBytes(cur.size)}</span>
            {cur.kind !== "audio" && <span>Resolução: {cur.width}×{cur.height}</span>}
            {cur.kind !== "image" && <span>Duração: {fmtShort(cur.duration)}</span>}
            <span>Usos: {usage(cur.id)}×</span>
            <span>{cur.kind !== "image" ? (cur.peaks ? "Onda sonora ✓" : "Sem análise de áudio") : ""}</span>
          </div>
          <div className="mb-2 flex gap-1">
            <Select
              value={cur.tag}
              onChange={(v) => A.updateMedia(cur.id, { tag: v })}
              options={TAGS.map((t) => ({ value: t.id, label: t.label }))}
              className="flex-1"
              title="Etiqueta"
            />
            <Select
              value={cur.folder}
              onChange={(v) => A.updateMedia(cur.id, { folder: v })}
              options={[{ value: "", label: "(sem pasta)" }, ...folders.map((f) => ({ value: f, label: f }))]}
              className="flex-1"
              title="Mover para pasta"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            <Btn variant="primary" onClick={() => A.addMediaClip(cur.id)} disabled={cur.missing}>
              <Plus size={13} /> Na timeline
            </Btn>
            <Btn variant="solid" onClick={() => A.updateMedia(cur.id, { favorite: !cur.favorite })}>
              <Star size={13} className={cur.favorite ? "fill-yellow-400 text-yellow-400" : ""} /> Favorito
            </Btn>
            <Btn variant="solid" onClick={() => pickFiles(ACCEPT, false, (f) => void A.replaceMedia(cur.id, f[0]))} title="Substituir o arquivo por outro mantendo os clipes">
              <RefreshCw size={13} /> Substituir
            </Btn>
            <Btn
              variant="danger"
              onClick={() => {
                A.removeMedia(cur.id);
                setSel(null);
              }}
            >
              <Trash2 size={13} /> Remover
            </Btn>
          </div>
        </div>
      )}
    </div>
  );
}
