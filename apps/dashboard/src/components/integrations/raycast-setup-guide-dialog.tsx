"use client";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogDescription,
} from "@notra/ui/components/shared/responsive-dialog";

interface RaycastSetupGuideDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationSlug: string;
}
export function RaycastSetupGuideDialog({
  open,
  onOpenChange,
}: RaycastSetupGuideDialogProps) {
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent>
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>
            Raycast setup unavailable
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            We are reviewing this integration. Do not enter Kolaria API keys
            into third-party extensions.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
