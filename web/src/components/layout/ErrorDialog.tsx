import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useErrorDialog } from "@/lib/errors";

export function ErrorDialog() {
  const { title, message, close } = useErrorDialog();
  return (
    <Dialog open={message !== null} onOpenChange={(o) => !o && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words text-sm">{message}</pre>
        <DialogFooter>
          <Button onClick={close}>Fermer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
