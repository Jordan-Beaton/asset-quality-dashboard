import { Suspense } from "react";
import { InternalItpPage } from "../../../src/components/InternalItpPage";

export default function Page() {
  return (
    <Suspense fallback={<main>Loading internal ITPs...</main>}>
      <InternalItpPage />
    </Suspense>
  );
}
