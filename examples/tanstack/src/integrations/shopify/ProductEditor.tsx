import { useState } from "react";
import type { ValEditorProps } from "@valbuild/tanstack";
import type { t } from "../../../val.config";
import type { productFields } from "../../routes/_site.integrations.val";
import { Chosen, EditorPanel, SearchAndChoose, ManageLink } from "../editorUi";
import { searchProducts } from "./functions";

const search = (query: string) => searchProducts({ data: query });

/** Choose a product from the shop. */
export default function ProductEditor({
  value,
  onChange,
  readonly,
}: ValEditorProps<t.inferSource<typeof productFields>>) {
  const [choosing, setChoosing] = useState(value.productId === "");
  return (
    <EditorPanel>
      {value.productId !== "" && (
        <Chosen
          image={value.image}
          title={value.title}
          detail={value.handle}
          {...(!readonly && {
            action: choosing ? "Keep this one" : "Choose another product",
            onAction: () => setChoosing(!choosing),
          })}
        />
      )}
      {choosing && !readonly && (
        <SearchAndChoose
          label="Search the shop"
          search={search}
          current={value.productId}
          onChoose={({ id, handle, title, image }) => {
            void onChange({ ...value, productId: id, handle, title, image });
            setChoosing(false);
          }}
        />
      )}
      <ManageLink href="https://admin.shopify.com/">
        Manage products in Shopify
      </ManageLink>
    </EditorPanel>
  );
}
