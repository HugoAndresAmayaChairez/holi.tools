type HoliQrReaderModule = typeof import('@holi/wasm-qr-reader');

let readerPromise: Promise<HoliQrReaderModule> | null = null;

/**
 * Loads the QR decoder on first use. It is heavier than the generator, so
 * keep it out of any code that runs while the page opens.
 */
export function getHoliQrReader(): Promise<HoliQrReaderModule> {
    readerPromise ??= (async () => {
        const mod = await import('@holi/wasm-qr-reader');
        await mod.default();
        return mod;
    })().catch((error) => {
        readerPromise = null;
        throw error;
    });
    return readerPromise;
}
