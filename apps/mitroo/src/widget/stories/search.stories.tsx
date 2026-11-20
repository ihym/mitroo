import type { Meta, StoryObj } from "@storybook/react-vite";
import * as fixtures from "./fixtures";
import { Hosted } from "./host";

// What company_overview shows when a name matches several companies and the
// client cannot ask the person which one.
const meta = {
  title: "Search results",
  component: Hosted,
} satisfies Meta<typeof Hosted>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FromGemi: Story = {
  name: "From GEMI",
  args: { view: { kind: "search", search: fixtures.searchInGemi } },
};

export const FromKimdis: Story = {
  name: "From KIMDIS, without a GEMI key",
  args: { view: { kind: "search", search: fixtures.searchInKimdis } },
};

export const GemiTooSlow: Story = {
  name: "From KIMDIS, GEMI too slow",
  args: { view: { kind: "search", search: fixtures.searchWhenGemiIsSlow } },
};

export const NoMatches: Story = {
  name: "No matches",
  args: { view: { kind: "search", search: fixtures.searchWithoutMatches } },
};
