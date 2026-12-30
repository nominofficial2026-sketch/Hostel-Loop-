import Link from "next/link";

export default function NotFound() {
  return (
    <div className="grid min-h-[60vh] place-items-center px-4">
      <div className="max-w-md p-8 text-center">
        <h1 className="font-display text-[30px] uppercase leading-none">Not available</h1>
        <p className="mt-2 text-[14px] text-muted-foreground">This page does not exist, or your role does not include it.</p>
        <Link href="/dashboard" className="mt-5 inline-flex h-11 items-center rounded-full bg-primary px-5 text-[14px] font-medium text-primary-foreground">Go to dashboard</Link>
      </div>
    </div>
  );
}
