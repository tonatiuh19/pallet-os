import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DataGrid } from "./DataGrid";

describe("DataGrid", () => {
  afterEach(() => cleanup());

  it("searches, sorts, and pages from the parent", async () => {
    const onQ = vi.fn();
    const onSort = vi.fn();
    const onPage = vi.fn();
    render(
      <DataGrid
        data={[{ id: "1", name: "Dock" }]}
        rowKey={(row) => row.id}
        q=""
        onQ={onQ}
        sortBy="name"
        sortDir="asc"
        onSort={onSort}
        page={{ page: 1, limit: 25, total: 40, totalPages: 2 }}
        onPageChange={onPage}
        columns={[{ key: "name", label: "Name", sortable: true, render: (row) => row.name }]}
      />,
    );
    expect(screen.getByText("Dock")).toBeInTheDocument();
    expect(screen.getByText("1 to 25 of 40")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Search"), "d");
    expect(onQ).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Name" }));
    expect(onSort).toHaveBeenCalledWith("name");
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(onPage).toHaveBeenCalledWith(2);
  });

  it("shows card and row skeletons while the first page loads", () => {
    render(
      <DataGrid
        data={[]}
        rowKey={(row: { id: string }) => row.id}
        q=""
        onQ={() => undefined}
        isLoading
        columns={[{ key: "name", label: "Name", sortable: true }]}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    expect(screen.getAllByRole("status")[0].querySelectorAll(".pallet-bone").length).toBeGreaterThan(4);
  });

  it("opens a row and leaves a link inside it alone", async () => {
    const onRow = vi.fn();
    render(
      <DataGrid
        data={[{ id: "1", name: "Dock" }]}
        rowKey={(row) => row.id}
        q=""
        onQ={() => undefined}
        onRowClick={onRow}
        columns={[
          { key: "name", label: "Name", render: (row) => row.name },
          { key: "pdf", label: "PDF", render: () => <a href="/pdf">PDF</a> },
        ]}
      />,
    );
    await userEvent.click(screen.getByRole("link", { name: "PDF" }));
    expect(onRow).not.toHaveBeenCalled();
    await userEvent.click(screen.getByText("Dock"));
    expect(onRow).toHaveBeenCalledTimes(1);
  });
});