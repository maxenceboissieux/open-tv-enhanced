import { ArrowLeft } from "lucide-react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";

interface BreadcrumbsProps {
  title: string;
  /** Parent section label shown before the title, e.g. "Séries". */
  parent?: string;
  showBack?: boolean;
}

export function Breadcrumbs({ title, parent, showBack = false }: BreadcrumbsProps) {
  const navigate = useNavigate();
  return (
    <div className="flex items-center gap-3">
      {showBack && (
        <Button variant="ghost" size="icon" aria-label="Retour" onClick={() => navigate(-1)}>
          <ArrowLeft className="size-5" />
        </Button>
      )}
      <div>
        {parent && (
          <nav aria-label="Fil d'Ariane" className="text-xs text-zinc-500">
            {parent} <span aria-hidden>/</span> <span aria-current="page">{title}</span>
          </nav>
        )}
        <h1 className="text-2xl font-extrabold tracking-tight">{title}</h1>
      </div>
    </div>
  );
}
