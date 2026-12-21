import React from "react";
import { CheckoutWorkbench } from "@/components/CheckoutWorkbench";

export default async function PayDynamicPage({
  params,
}: {
  params: Promise<{ wAddress: string }>;
}) {
  const { wAddress } = await params;
  return <CheckoutWorkbench initialWAddress={decodeURIComponent(wAddress)} />;
}
