import type { Meta, StoryObj } from "@storybook/react-vite";
import * as fixtures from "./fixtures";
import { Hosted } from "./host";

const meta = {
  title: "Ownership",
  component: Hosted,
} satisfies Meta<typeof Hosted>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Graph: Story = {
  name: "Partner companies two levels up",
  args: { view: { kind: "ownership", graph: fixtures.alfaOwnership } },
};

export const InTheCompanyView: Story = {
  name: "In the company view",
  args: {
    view: {
      kind: "company",
      overview: fixtures.alfa,
      tab: "ownership",
      ownership: fixtures.alfaOwnership,
    },
  },
};

export const NoOwners: Story = {
  name: "No partners listed",
  args: { view: { kind: "ownership", graph: fixtures.noOwners } },
};

export const Failing: Story = {
  name: "GEMI not answering",
  args: { view: { kind: "ownership", graph: fixtures.ownershipFailing } },
};

export const NoKey: Story = {
  name: "No GEMI key",
  args: { view: { kind: "ownership", graph: fixtures.ownershipWithoutKey } },
};

export const OnAPhone: Story = {
  name: "On a phone",
  args: { view: { kind: "ownership", graph: fixtures.alfaOwnership } },
  globals: { viewport: { value: "phone", isRotated: false } },
};
