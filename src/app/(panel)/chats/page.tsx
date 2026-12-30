// Solo se ve en computadora: en el teléfono la lista ocupa toda la pantalla
export default function NoChatSelected() {
  return (
    <div className="grid flex-1 place-items-center bg-wall p-8">
      <p className="max-w-64 text-center text-soft">Elige un chat para ver los mensajes y contestar.</p>
    </div>
  );
}
