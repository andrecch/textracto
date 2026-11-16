import { useEffect } from "react";
import { ThemeProvider } from "next-themes";
import { RouterProvider } from "react-router-dom";
import { toast } from "sonner";
import { router } from "@/app/routes";
import { Toaster } from "@/components/ui/sonner";
import { consumeModelFallbackNotice } from "@/stores/settingsStore";
import i18n from "@/i18n";

function App() {
  useEffect(() => {
    const retiredModel = consumeModelFallbackNotice();
    if (retiredModel) {
      toast.warning(i18n.t("settings.modelRetiredNotice", { model: retiredModel }));
    }
  }, []);

  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      <RouterProvider router={router} />
      <Toaster />
    </ThemeProvider>
  );
}

export default App;
