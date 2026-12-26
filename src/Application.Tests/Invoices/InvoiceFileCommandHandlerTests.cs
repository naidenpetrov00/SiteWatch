using Application.Invoices.Commands;
using Application.SeedWork.Interfaces;
using Microsoft.Extensions.Logging.Abstractions;
using NSubstitute;

namespace Application.Tests.Invoices;

public sealed class InvoiceFileCommandHandlerTests
{
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task CreateFromFile_uploads_a_pdf_and_creates_a_review_draft_for_the_submitting_site(bool uploadPhoto)
    {
        var invoices = Substitute.For<IInvoiceService>();
        var blobs = Substitute.For<IInvoiceBlobService>();
        var renderer = Substitute.For<IInvoicePhotoRenderer>();
        var user = Substitute.For<IUser>();
        user.Id.Returns("worker-1");
        var siteId = Guid.NewGuid();
        var handler = CreateFromFileHandler(invoices, blobs, user, renderer);
        await using var input = uploadPhoto
            ? new UploadedInvoiceFile(new MemoryStream([0xFF, 0xD8, 0xFF]), "invoice.jpg", "image/jpeg", 3)
            : PdfFile();
        await using var renderedPdf = PdfFile();
        renderer.RenderPdfAsync(Arg.Any<IReadOnlyList<UploadedInvoiceFile>>(), CancellationToken.None)
            .Returns(Task.FromResult(renderedPdf));

        var result = await handler.Handle(new CreateInvoiceFromFileCommand(siteId, input), CancellationToken.None);

        Assert.NotEqual(Guid.Empty, result);
        await invoices.Received(1).EnsureUserCanAccessSiteAsync(siteId, "worker-1", CancellationToken.None);
        await invoices.Received(1).CreateSiteDraftAsync(result, siteId, "worker-1", CancellationToken.None);
        await invoices.DidNotReceiveWithAnyArgs().CreateDraftAsync(default, default);
        if (uploadPhoto)
        {
            await renderer.Received(1).RenderPdfAsync(Arg.Is<IReadOnlyList<UploadedInvoiceFile>>(photos =>
                photos.Count == 1 && photos[0].FileName == "invoice.jpg" && photos[0].ContentType == "image/jpeg"),
                CancellationToken.None);
            await blobs.Received(1).UploadAsync(result, renderedPdf, CancellationToken.None);
        }
        else
        {
            await renderer.DidNotReceiveWithAnyArgs().RenderPdfAsync(default!, default);
            await blobs.Received(1).UploadAsync(result, Arg.Is<UploadedInvoiceFile>(file =>
                file.FileName == input.FileName && file.ContentType == "application/pdf" && file.Length == input.Length),
                CancellationToken.None);
        }
    }

    [Fact]
    public async Task CreateFromFile_deletes_the_uploaded_blob_when_the_site_draft_was_not_saved()
    {
        var siteId = Guid.NewGuid();
        var invoices = Substitute.For<IInvoiceService>();
        invoices.CreateSiteDraftAsync(Arg.Any<Guid>(), siteId, "worker-1", CancellationToken.None)
            .Returns(Task.FromException(new InvalidOperationException("database failed")));
        invoices.DraftExistsAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>()).Returns(Task.FromResult(false));
        var blobs = Substitute.For<IInvoiceBlobService>();
        var user = Substitute.For<IUser>();
        user.Id.Returns("worker-1");
        var handler = CreateFromFileHandler(invoices, blobs, user);
        await using var input = PdfFile();

        await Assert.ThrowsAsync<InvalidOperationException>(() => handler.Handle(
            new CreateInvoiceFromFileCommand(siteId, input), CancellationToken.None));

        await blobs.Received(1).DeleteIfExistsAsync(Arg.Any<Guid>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task CreateFromFile_rejects_anonymous_users_before_uploading()
    {
        var blobs = Substitute.For<IInvoiceBlobService>();
        var user = Substitute.For<IUser>();
        user.Id.Returns((string?)null);
        var handler = CreateFromFileHandler(Substitute.For<IInvoiceService>(), blobs, user);
        await using var input = PdfFile();

        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => handler.Handle(
            new CreateInvoiceFromFileCommand(Guid.NewGuid(), input), CancellationToken.None));
        await blobs.DidNotReceiveWithAnyArgs().UploadAsync(default, default!, default);
    }

    [Fact]
    public async Task CreateFromFile_does_not_upload_when_the_user_cannot_access_the_site()
    {
        var invoices = Substitute.For<IInvoiceService>();
        invoices.EnsureUserCanAccessSiteAsync(Arg.Any<Guid>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromException(new UnauthorizedAccessException()));
        var blobs = Substitute.For<IInvoiceBlobService>();
        var user = Substitute.For<IUser>();
        user.Id.Returns("worker-1");
        await using var input = PdfFile();

        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => CreateFromFileHandler(invoices, blobs, user)
            .Handle(new CreateInvoiceFromFileCommand(Guid.NewGuid(), input), CancellationToken.None));

        await blobs.DidNotReceiveWithAnyArgs().UploadAsync(default, default!, default);
        await invoices.DidNotReceiveWithAnyArgs().CreateSiteDraftAsync(default, default, default!, default);
    }

    [Fact]
    public async Task UploadFile_checks_that_the_invoice_exists_before_replacing_its_blob()
    {
        var invoices = Substitute.For<IInvoiceService>();
        var blobs = Substitute.For<IInvoiceBlobService>();
        var invoiceId = Guid.NewGuid();
        var handler = new UploadInvoiceFileCommandHandler(invoices, blobs);
        await using var input = PdfFile();

        await handler.Handle(new UploadInvoiceFileCommand(invoiceId, input), CancellationToken.None);

        await invoices.Received(1).EnsureInvoiceExistsAsync(invoiceId, CancellationToken.None);
        await blobs.Received(1).UploadAsync(invoiceId, Arg.Is<UploadedInvoiceFile>(file =>
            file.FileName == "invoice.pdf" && file.ContentType == "application/pdf"), CancellationToken.None);
    }

    [Fact]
    public async Task UploadFile_does_not_write_a_blob_when_validation_fails()
    {
        var blobs = Substitute.For<IInvoiceBlobService>();
        var handler = new UploadInvoiceFileCommandHandler(Substitute.For<IInvoiceService>(), blobs);
        await using var input = new UploadedInvoiceFile(
            new MemoryStream([0x25, 0x50, 0x44, 0x46, 0x2D]), "invoice.pdf", "image/png", 5);

        await Assert.ThrowsAsync<FluentValidation.ValidationException>(() => handler.Handle(
            new UploadInvoiceFileCommand(Guid.NewGuid(), input), CancellationToken.None));

        await blobs.DidNotReceiveWithAnyArgs().UploadAsync(default, default!, default);
    }

    private static CreateInvoiceFromFileCommandHandler CreateFromFileHandler(
        IInvoiceService invoices, IInvoiceBlobService blobs, IUser user, IInvoicePhotoRenderer? renderer = null) =>
        new(invoices, new InvoiceDraftWriter(invoices, blobs, NullLogger<InvoiceDraftWriter>.Instance),
            renderer ?? Substitute.For<IInvoicePhotoRenderer>(), user);

    private static UploadedInvoiceFile PdfFile() => new(
        new MemoryStream([0x25, 0x50, 0x44, 0x46, 0x2D]), "invoice.pdf", "application/pdf", 5);
}
