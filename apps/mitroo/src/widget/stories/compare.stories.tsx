import type { Meta, StoryObj } from "@storybook/react-vite";
import * as fixtures from "./fixtures";
import { Hosted } from "./host";

const meta = {
  title: "Comparison",
  component: Hosted,
} satisfies Meta<typeof Hosted>;

export default meta;
type Story = StoryObj<typeof meta>;

export const TwoCompanies: Story = {
  name: "Two companies",
  args: { view: { kind: "compare", comparison: fixtures.twoCompanies } },
};

export const FourCompanies: Story = {
  name: "Four, one struck off and one failing",
  args: { view: { kind: "compare", comparison: fixtures.fourCompanies } },
};

export const OnAPhone: Story = {
  name: "On a phone",
  args: { view: { kind: "compare", comparison: fixtures.fourCompanies } },
  globals: { viewport: { value: "phone", isRotated: false } },
};
