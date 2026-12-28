import type { Meta, StoryObj } from "@storybook/react-vite";
import * as fixtures from "./fixtures";
import { Hosted } from "./host";

const meta = {
  title: "Company overview",
  component: Hosted,
} satisfies Meta<typeof Hosted>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Registered: Story = {
  name: "Registered, with contracts and payments",
  args: { view: { kind: "company", overview: fixtures.alfa } },
};

export const Indebted: Story = {
  name: "On ΑΑΔΕ's list of debtors",
  args: { view: { kind: "company", overview: fixtures.alfaIndebted } },
};

export const WithoutGemiKey: Story = {
  name: "Without a GEMI key",
  args: { view: { kind: "company", overview: fixtures.alfaWithoutKey } },
};

export const StruckOff: Story = {
  name: "Struck off, nothing in the period",
  args: { view: { kind: "company", overview: fixtures.gamma } },
};

export const Unknown: Story = {
  name: "Unknown to every register",
  args: { view: { kind: "company", overview: fixtures.unknown } },
};

export const RegistersFailing: Story = {
  name: "Every register failing",
  args: { view: { kind: "company", overview: fixtures.failing } },
};

export const OpenedFromSearch: Story = {
  name: "Opened from search results",
  args: {
    view: {
      kind: "company",
      overview: fixtures.alfa,
      back: {
        label: "Αποτελέσματα αναζήτησης",
        view: { kind: "search", search: fixtures.searchInGemi },
      },
    },
  },
};

export const OnAPhone: Story = {
  name: "On a phone",
  args: { view: { kind: "company", overview: fixtures.alfa } },
  globals: { viewport: { value: "phone", isRotated: false } },
};
