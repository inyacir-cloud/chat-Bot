import Link from "next/link";
import { buttonClass } from "@/components/styles";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center p-8 text-center">
      <div>
        <h1 className="display text-2xl">Esta página no existe</h1>
        <p className="mt-2 text-soft">Quizá el enlace está mal escrito o la página cambió de lugar.</p>
        <Link href="/" className={`${buttonClass()} mt-6`}>
          Ir a Inicio
        </Link>
      </div>
    </main>
  );
}
