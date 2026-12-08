export const paths = {
    identity: {
        signUp: "/identity/signUp",
        signIn: "/identity/signIn",
        sendVerification: "/identity/sendVerification",
        verifyEmail: "/identity/verifyEmail",
        resendEmail: "/identity/sendVerification",
    },
    sites: {
        getByUserId: (userId: string) => `/sites/sitesByUser/${userId}`,
    },
    cameras: {
        getBySiteId: (siteId: string) => `/cameras/site/${siteId}/cameras`,
        getById: (cameraId: string) => `/cameras/${cameraId}`,
        getSnapshot: (cameraId: string) => `/cameras/${cameraId}/snapshot`,
        startPtzMovement: (cameraId: string) => `/cameras/${cameraId}/ptz/start`,
        stopPtzMovement: (cameraId: string) => `/cameras/${cameraId}/ptz/stop`,
        movePtzRelatively: (cameraId: string) => `/cameras/${cameraId}/ptz/relative`,
        createWithDetails: "/cameras/withDetails",
        create: "/cameras",
        delete: (cameraId: string) => `/cameras/${cameraId}`,
        moveToSite: (cameraId: string) => `/cameras/${cameraId}/site`,
    },
    images: {
        create: (siteId: string) => `/images/${siteId}`,
        getIdsBySiteId: (siteId: string) => `/images/images${siteId}`,
        getById: (imageId: string) => `/images/${imageId}`,
    },
    videos: {
        create: (siteId: string) => `/videos/${siteId}`,
        getIdsBySiteId: (siteId: string) => `/videos/site/${siteId}`,
        getById: (videoId: string) => `/videos/${videoId}`,
        getSnapshotById: (snapshotId: string) => `/videos/snapshot/${snapshotId}`,
    },
    files: {
        create: (siteId: string) => `/files/${siteId}`,
        getIdsBySiteId: (siteId: string) => `/files/files${siteId}`,
        getById: (fileId: string) => `/files/${fileId}`,
    },
    invoices: {
        getBySiteId: (siteId: string) => `/invoices/site/${siteId}`,
        createFromFile: (siteId: string) => `/invoices/site/${siteId}/file`,
        getFileAccess: (siteId: string, invoiceId: string) =>
            `/invoices/site/${siteId}/${invoiceId}/file-access`,
    },
    insurance: {
        policies: (siteId: string) => `/sites/${siteId}/insurance/policies`,
        policy: (siteId: string, policyId: string) =>
            `/sites/${siteId}/insurance/policies/${policyId}`,
        document: (siteId: string, policyId: string) =>
            `/sites/${siteId}/insurance/policies/${policyId}/document`,
        requests: (siteId: string) => `/client/sites/${siteId}/insurance/requests`,
        request: (siteId: string, requestId: string) =>
            `/client/sites/${siteId}/insurance/requests/${requestId}`,
    },
    issues: {
        create: "/issues",
        getById: (issueId: string) => `/issues/${issueId}`,
        getBySiteId: (siteId: string) => `/issues/site/${siteId}`,
        attachments: (issueId: string) => `/issues/${issueId}/attachments`,
        attachmentAccess: (issueId: string, attachmentId: string) =>
            `/issues/${issueId}/attachments/${attachmentId}/access`,
    },
    mobileAssets: {
        byId: (assetId: string) => `/mobile/assets/${assetId}`,
        byQr: "/mobile/assets/discovery/qr",
        register: "/mobile/assets/registrations",
        registration: (assetId: string) => `/mobile/assets/registrations/${assetId}`,
        search: "/mobile/assets/search",
        sites: "/mobile/assets/sites",
    },
    proposals: {
        getBySiteId: (siteId: string) => `/client/sites/${siteId}/proposals`,
        getById: (siteId: string, proposalId: string) =>
            `/client/sites/${siteId}/proposals/${proposalId}`,
        respond: (siteId: string, proposalId: string) =>
            `/client/sites/${siteId}/proposals/${proposalId}/response`,
        respondToSupplement: (siteId: string, proposalId: string, supplementId: string) =>
            `/client/sites/${siteId}/proposals/${proposalId}/supplements/${supplementId}/response`,
        requestChanges: (siteId: string, proposalId: string) =>
            `/client/sites/${siteId}/proposals/${proposalId}/change-requests`,
        withdrawChanges: (siteId: string, proposalId: string, requestId: string) =>
            `/client/sites/${siteId}/proposals/${proposalId}/change-requests/${requestId}/withdraw`,
        getPdfAccess: (siteId: string, proposalId: string) =>
            `/client/sites/${siteId}/proposals/${proposalId}/pdf-access`,
    },
};
