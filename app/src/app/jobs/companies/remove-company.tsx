"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { removeCompany } from "./actions";

/** For companies JobPilot added by itself. */
export function RemoveCompany({ id, name }: { id: number; name: string }) {
  const [saving, startSaving] = useTransition();
  const remove = () =>
    startSaving(async () => {
      try {
        await removeCompany(id);
        toast.success(`${name} removed from the watchlist`);
      } catch {
        toast.error("Not removed. Check the terminal running JobPilot for the error.");
      }
    });
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button size="sm" variant="ghost" disabled={saving}>
          Remove
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent title={`Remove ${name}?`}>
        <AlertDialogDescription className="mt-2 text-small text-muted-foreground">
          Its board won&apos;t be fetched or discovered again. Jobs already saved from it stay.
        </AlertDialogDescription>
        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button variant="ghost">Cancel</Button>
          </AlertDialogCancel>
          <AlertDialogCancel asChild>
            <Button variant="destructive" onClick={remove}>
              Remove
            </Button>
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
