import type { Meta, StoryObj } from "@storybook/react-vite";
import * as fixtures from "./fixtures";
import { Hosted } from "./host";

const meta = {
  title: "Public body",
  component: Hosted,
} satisfies Meta<typeof Hosted>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Receivers: Story = {
  name: "Receivers ranked, partly read",
  args: { view: { kind: "body", overview: fixtures.body } },
};

export const NothingPaid: Story = {
  name: "Nothing paid in the period",
  args: { view: { kind: "body", overview: fixtures.bodyWithoutPayments } },
};

export const DiavgeiaFailing: Story = {
  name: "Diavgeia failing",
  args: { view: { kind: "body", overview: fixtures.bodyFailing } },
};
