import type { Meta, StoryObj } from "@storybook/react-vite";
import { Hosted } from "./host";

const meta = {
  title: "Waiting and errors",
  component: Hosted,
} satisfies Meta<typeof Hosted>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Waiting: Story = {
  name: "Waiting for the result",
  args: { view: { kind: "waiting", label: "Αναζήτηση για «δοκιμ»…" } },
};

export const Failed: Story = {
  name: "Lookup failed",
  args: {
    view: {
      kind: "error",
      message: "KIMDIS did not answer within 30 seconds. Try again shortly.",
    },
  },
};

export const Cancelled: Story = {
  name: "Lookup cancelled",
  args: { view: { kind: "error", message: "Η αναζήτηση ακυρώθηκε." } },
};
