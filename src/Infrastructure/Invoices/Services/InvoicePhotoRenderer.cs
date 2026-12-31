using Application.Invoices.Commands;
using Application.SeedWork.Interfaces;
using FluentValidation;
using FluentValidation.Results;
using ImageMagick;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.Formats;
using SixLabors.ImageSharp.Formats.Jpeg;
using SixLabors.ImageSharp.Processing;

namespace Infrastructure.Invoices.Services;

internal sealed class InvoicePhotoRenderer : IInvoicePhotoRenderer
{
    private const int MaxDimension = 12_000;
    private const long MaxPixels = 50_000_000;
    private const int PdfImageSize = 2_600;
    private const int ThumbnailSize = 480;
    private static readonly SemaphoreSlim DecodeSlots = new(2);

    public async Task<UploadedInvoiceFile> RenderPdfAsync(
        IReadOnlyList<UploadedInvoiceFile> photos, CancellationToken cancellationToken)
    {
        var pages = new List<byte[]>(photos.Count);
        foreach (var photo in photos)
        {
            pages.Add(await RenderJpegAsync(photo, PdfImageSize, cancellationToken));
        }

        cancellationToken.ThrowIfCancellationRequested();
        var pdf = Document.Create(document =>
        {
            foreach (var pageImage in pages)
            {
                document.Page(page =>
                {
                    page.Size(PageSizes.A4);
                    page.Margin(12);
                    page.Content().AlignCenter().AlignMiddle().Image(pageImage).FitArea();
                });
            }
        }).GeneratePdf();

        if (pdf.LongLength > InvoiceFileValidation.MaxFileSize)
        {
            throw new ValidationException(
                [new ValidationFailure("photos", "The resulting PDF cannot exceed 20 MB.")]);
        }

        var name = photos.Count == 1
            ? Path.ChangeExtension(photos[0].FileName, ".pdf")
            : "invoice-photos.pdf";
        return new UploadedInvoiceFile(new MemoryStream(pdf, writable: false), name, "application/pdf", pdf.LongLength);
    }

    public Task<byte[]> RenderThumbnailAsync(UploadedInvoiceFile photo, CancellationToken cancellationToken) =>
        RenderJpegAsync(photo, ThumbnailSize, cancellationToken);

    private static async Task<byte[]> RenderJpegAsync(
        UploadedInvoiceFile photo, int targetSize, CancellationToken cancellationToken)
    {
        await DecodeSlots.WaitAsync(cancellationToken);
        try
        {
            cancellationToken.ThrowIfCancellationRequested();
            photo.Stream.Position = 0;
            if (photo.ContentType is "image/heic" or "image/heif")
            {
                return RenderHeif(photo.Stream, (uint)targetSize);
            }

            var options = new DecoderOptions
            {
                MaxFrames = 1,
                TargetSize = new Size(targetSize, targetSize)
            };
            var info = await Image.IdentifyAsync(new DecoderOptions { MaxFrames = 1 }, photo.Stream, cancellationToken);
            EnsureSupportedDimensions(info.Width, info.Height);
            photo.Stream.Position = 0;
            using var image = await Image.LoadAsync(options, photo.Stream, cancellationToken);
            image.Mutate(context => context.AutoOrient().BackgroundColor(Color.White));

            using var jpeg = new MemoryStream();
            await image.SaveAsJpegAsync(jpeg, new JpegEncoder { Quality = 88, SkipMetadata = true }, cancellationToken);
            return jpeg.ToArray();
        }
        catch (Exception exception) when (exception is UnknownImageFormatException
                                         or InvalidImageContentException
                                         or MagickException
                                         or NotSupportedException)
        {
            throw new ValidationException(
                [new ValidationFailure("photos", $"The photo '{photo.FileName}' could not be decoded.")]);
        }
        finally
        {
            DecodeSlots.Release();
        }
    }

    private static byte[] RenderHeif(Stream stream, uint targetSize)
    {
        var settings = new MagickReadSettings { Format = MagickFormat.Heic, FrameIndex = 0, FrameCount = 1 };
        using var image = new MagickImage();
        image.Ping(stream, settings);
        EnsureSupportedDimensions(image.Width, image.Height);
        stream.Position = 0;
        image.Read(stream, settings);
        image.AutoOrient();
        if (image.Width > targetSize || image.Height > targetSize)
        {
            image.Resize(targetSize, targetSize);
        }

        image.Strip();
        image.Quality = 88;
        return image.ToByteArray(MagickFormat.Jpeg);
    }

    private static void EnsureSupportedDimensions(long width, long height)
    {
        if (width <= 0 || height <= 0 || width > MaxDimension || height > MaxDimension || width * height > MaxPixels)
        {
            throw new ValidationException(
                [new ValidationFailure("photos", "A photo exceeds the supported image dimensions.")]);
        }
    }
}
