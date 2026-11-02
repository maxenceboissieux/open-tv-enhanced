import { Download as DownloadIcon, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { useDownloadsStore, type DownloadStatus } from "@/store/downloads-store";

const STATUS_LABELS: Record<DownloadStatus, string> = {
  running: "En cours",
  done: "Terminé",
  error: "Erreur",
  aborted: "Annulé",
};

export function DownloadManager() {
  const downloads = useDownloadsStore((s) => s.downloads);
  const abort = useDownloadsStore((s) => s.abort);
  const clearFinished = useDownloadsStore((s) => s.clearFinished);
  const list = [...downloads.values()];
  if (list.length === 0) return null;
  const running = list.filter((d) => d.status === "running").length;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Téléchargements" className="relative">
          <DownloadIcon className="size-5" />
          {running > 0 && (
            <Badge className="absolute -right-1 -top-1 h-4 min-w-4 px-1 text-[10px]">{running}</Badge>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-3">
        {list.map((d) => (
          <div key={d.id} className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-sm" title={d.channel.name}>
                {d.channel.name}
              </span>
              {d.status === "running" ? (
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-6"
                  aria-label={`Annuler le téléchargement de ${d.channel.name}`}
                  onClick={() => void abort(d.id)}
                >
                  <X className="size-4" />
                </Button>
              ) : (
                <span className="text-xs text-muted-foreground">{STATUS_LABELS[d.status]}</span>
              )}
            </div>
            {d.status === "running" && <Progress value={d.progress} aria-label={`Progression ${d.channel.name}`} />}
          </div>
        ))}
        {running < list.length && (
          <Button variant="outline" size="sm" className="w-full" onClick={clearFinished}>
            Effacer les terminés
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
