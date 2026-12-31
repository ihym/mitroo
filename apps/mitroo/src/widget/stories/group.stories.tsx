import type { Meta, StoryObj } from "@storybook/react-vite";
import * as fixtures from "./fixtures";
import { Hosted } from "./host";

const meta = {
  title: "Related companies",
  component: Hosted,
} satisfies Meta<typeof Hosted>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Found: Story = {
  name: "Found",
  args: { view: { kind: "group", group: fixtures.alfaGroup } },
};

export const InPart: Story = {
  name: "Checked in part",
  args: { view: { kind: "group", group: fixtures.groupInPart } },
};

export const NoPeople: Story = {
  name: "Nobody listed",
  args: { view: { kind: "group", group: fixtures.groupWithoutPeople } },
};

export const Failing: Story = {
  name: "GEMI not answering",
  args: { view: { kind: "group", group: fixtures.groupFailing } },
};

export const OnAPhone: Story = {
  name: "On a phone",
  args: { view: { kind: "group", group: fixtures.alfaGroup } },
  globals: { viewport: { value: "phone", isRotated: false } },
};
