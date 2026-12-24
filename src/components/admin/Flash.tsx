export function Flash({
  searchParams,
}: {
  searchParams: { notice?: string; error?: string };
}) {
  if (!searchParams.error && !searchParams.notice) return null;
  return (
    <>
      {searchParams.error ? (
        <div className="banner banner-error" role="alert">
          <span>{searchParams.error}</span>
        </div>
      ) : null}
      {searchParams.notice ? (
        <div className="banner banner-success" role="status">
          <span>{searchParams.notice}</span>
        </div>
      ) : null}
    </>
  );
}
