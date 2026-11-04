import type { Preview } from "@storybook/react-vite";
import "../src/styles.css";

const preview: Preview = {
  globalTypes: {
    theme: {
      description: "The host's theme",
      toolbar: {
        title: "Theme",
        icon: "mirror",
        items: [
          { value: "light", title: "Light", icon: "sun" },
          { value: "dark", title: "Dark", icon: "moon" },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: {
    theme: "light",
    viewport: { value: "chat", isRotated: false },
  },
  parameters: {
    layout: "fullscreen",
    viewport: {
      // Hosts render the widget in the chat column, or full width on a phone.
      options: {
        chat: {
          name: "Chat column",
          styles: { width: "720px", height: "900px" },
        },
        phone: { name: "Phone", styles: { width: "375px", height: "760px" } },
      },
    },
  },
  decorators: [
    (Story, { globals }) => {
      // Hosts mark their theme with data-theme on <html>, which the widget's
      // styles follow. There is no document when stories.test.tsx renders.
      if (typeof document !== "undefined") {
        document.documentElement.dataset.theme = globals.theme;
        document.documentElement.style.colorScheme = globals.theme;
      }
      return <Story />;
    },
  ],
};

export default preview;
