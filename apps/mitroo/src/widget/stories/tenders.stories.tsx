import type { Meta, StoryObj } from "@storybook/react-vite";
import * as fixtures from "./fixtures";
import { Hosted } from "./host";

const meta = {
  title: "Open tenders",
  component: Hosted,
} satisfies Meta<typeof Hosted>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ClosingSoonest: Story = {
  name: "Closing soonest first",
  args: { view: { kind: "tenders", search: fixtures.tenders } },
};

export const NothingOpen: Story = {
  name: "Nothing open",
  args: { view: { kind: "tenders", search: fixtures.noTenders } },
};
