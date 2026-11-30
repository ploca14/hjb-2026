IF OBJECT_ID(N'[__EFMigrationsHistory]') IS NULL
BEGIN
    CREATE TABLE [__EFMigrationsHistory] (
        [MigrationId] nvarchar(150) NOT NULL,
        [ProductVersion] nvarchar(32) NOT NULL,
        CONSTRAINT [PK___EFMigrationsHistory] PRIMARY KEY ([MigrationId])
    );
END;
GO

BEGIN TRANSACTION;
IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE TABLE [DataIssues] (
        [Id] int NOT NULL IDENTITY,
        [EntityType] varchar(60) NOT NULL,
        [EntityId] int NOT NULL,
        [Rule] varchar(80) NOT NULL,
        [Detail] nvarchar(max) NOT NULL,
        [Status] nvarchar(40) NOT NULL,
        [CreatedAt] datetime2 NOT NULL,
        [ResolvedAt] datetime2 NULL,
        [ResolvedByUserId] int NULL,
        [ResolutionNote] nvarchar(max) NULL,
        CONSTRAINT [PK_DataIssues] PRIMARY KEY ([Id])
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE TABLE [Events] (
        [Id] bigint NOT NULL IDENTITY,
        [OccurredAt] datetime2 NOT NULL,
        [UserId] int NULL,
        [Actor] nvarchar(200) NOT NULL,
        [Type] varchar(60) NOT NULL,
        [EntityType] varchar(60) NOT NULL,
        [EntityId] int NOT NULL,
        [SeriesId] int NULL,
        [PatientId] int NULL,
        [Payload] nvarchar(max) NOT NULL,
        [Reason] nvarchar(max) NULL,
        CONSTRAINT [PK_Events] PRIMARY KEY ([Id])
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE TABLE [IntakeBatches] (
        [Id] int NOT NULL IDENTITY,
        [FileName] nvarchar(260) NOT NULL,
        [ReceivedAt] datetime2 NOT NULL,
        [Status] nvarchar(40) NOT NULL,
        [RowsRead] int NOT NULL,
        [RowsAccepted] int NOT NULL,
        [Error] nvarchar(max) NULL,
        CONSTRAINT [PK_IntakeBatches] PRIMARY KEY ([Id])
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE TABLE [LegacyImportRuns] (
        [Id] int NOT NULL IDENTITY,
        [StartedAt] datetime2 NOT NULL,
        [FinishedAt] datetime2 NULL,
        [Succeeded] bit NOT NULL,
        [Report] nvarchar(max) NOT NULL,
        CONSTRAINT [PK_LegacyImportRuns] PRIMARY KEY ([Id])
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE TABLE [Machines] (
        [Id] int NOT NULL IDENTITY,
        [Name] nvarchar(100) NOT NULL,
        [Note] nvarchar(max) NULL,
        [ExternalId] nvarchar(50) NULL,
        [IsActive] bit NOT NULL,
        [CreatedAt] datetime2 NOT NULL,
        [UpdatedAt] datetime2 NULL,
        [LegacyId] int NULL,
        CONSTRAINT [PK_Machines] PRIMARY KEY ([Id])
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE TABLE [OutboxMessages] (
        [Id] bigint NOT NULL IDENTITY,
        [Channel] nvarchar(40) NOT NULL,
        [MessageType] varchar(80) NOT NULL,
        [Payload] nvarchar(max) NOT NULL,
        [Status] nvarchar(40) NOT NULL,
        [Attempts] int NOT NULL,
        [CreatedAt] datetime2 NOT NULL,
        [NextAttemptAt] datetime2 NULL,
        [SentAt] datetime2 NULL,
        [LastError] nvarchar(max) NULL,
        [SeriesId] int NULL,
        [EventId] bigint NULL,
        CONSTRAINT [PK_OutboxMessages] PRIMARY KEY ([Id])
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE TABLE [Patients] (
        [Id] int NOT NULL IDENTITY,
        [BirthNumber] varchar(10) NOT NULL,
        [LastName] nvarchar(100) NOT NULL,
        [FirstName] nvarchar(100) NOT NULL,
        [CreatedAt] datetime2 NOT NULL,
        [UpdatedAt] datetime2 NULL,
        [LegacyId] int NULL,
        CONSTRAINT [PK_Patients] PRIMARY KEY ([Id])
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE TABLE [Roles] (
        [Id] int NOT NULL IDENTITY,
        [Name] nvarchar(50) NOT NULL,
        [DisplayName] nvarchar(100) NOT NULL,
        [Description] nvarchar(max) NULL,
        [IsSystem] bit NOT NULL,
        CONSTRAINT [PK_Roles] PRIMARY KEY ([Id])
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE TABLE [Sites] (
        [Id] int NOT NULL IDENTITY,
        [Name] nvarchar(100) NOT NULL,
        [Note] nvarchar(max) NULL,
        [ExternalId] nvarchar(50) NULL,
        [IsActive] bit NOT NULL,
        [CreatedAt] datetime2 NOT NULL,
        [UpdatedAt] datetime2 NULL,
        [LegacyId] int NULL,
        CONSTRAINT [PK_Sites] PRIMARY KEY ([Id])
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE TABLE [Techniques] (
        [Id] int NOT NULL IDENTITY,
        [Name] nvarchar(100) NOT NULL,
        [Note] nvarchar(max) NULL,
        [ExternalId] nvarchar(50) NULL,
        [PlanningDays] int NULL,
        [RequiresVerification] bit NOT NULL,
        [IsActive] bit NOT NULL,
        [CreatedAt] datetime2 NOT NULL,
        [UpdatedAt] datetime2 NULL,
        [LegacyId] int NULL,
        CONSTRAINT [PK_Techniques] PRIMARY KEY ([Id])
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE TABLE [WorkflowStepDefinitions] (
        [Step] nvarchar(40) NOT NULL,
        [Order] int NOT NULL,
        [DisplayName] nvarchar(100) NOT NULL,
        [ShortCode] nvarchar(5) NOT NULL,
        [ResponsibleRole] nvarchar(50) NULL,
        [Scope] nvarchar(40) NOT NULL,
        [IsReportedToAria] bit NOT NULL,
        [DeadlineRule] nvarchar(40) NOT NULL,
        CONSTRAINT [PK_WorkflowStepDefinitions] PRIMARY KEY ([Step])
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE TABLE [IntakeRecords] (
        [Id] int NOT NULL IDENTITY,
        [Source] nvarchar(40) NOT NULL,
        [SourceSystem] nvarchar(100) NOT NULL,
        [RequestId] nvarchar(200) NULL,
        [BatchId] int NULL,
        [IdempotencyKey] varchar(64) NOT NULL,
        [ReceivedAt] datetime2 NOT NULL,
        [BirthNumber] varchar(10) NOT NULL,
        [LastName] nvarchar(100) NOT NULL,
        [FirstName] nvarchar(100) NOT NULL,
        [CourseCode] nvarchar(20) NOT NULL,
        [CtSimulationDate] date NOT NULL,
        [Status] nvarchar(40) NOT NULL,
        [Proposal] nvarchar(40) NOT NULL,
        [Error] nvarchar(max) NULL,
        [ResolvedAt] datetime2 NULL,
        [ResolvedByUserId] int NULL,
        [PatientId] int NULL,
        [SeriesId] int NULL,
        CONSTRAINT [PK_IntakeRecords] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_IntakeRecords_IntakeBatches_BatchId] FOREIGN KEY ([BatchId]) REFERENCES [IntakeBatches] ([Id]) ON DELETE NO ACTION
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE TABLE [Series] (
        [Id] int NOT NULL IDENTITY,
        [PatientId] int NOT NULL,
        [Number] int NOT NULL,
        [LegacyCode] nvarchar(255) NULL,
        [CtSimulationDate] date NULL,
        [ContouringDate] date NULL,
        [RecordAndVerifyDate] date NULL,
        [StartDate] date NULL,
        [IsArchived] bit NOT NULL DEFAULT CAST(0 AS bit),
        [IsDeleted] bit NOT NULL DEFAULT CAST(0 AS bit),
        [Note] nvarchar(max) NULL,
        [HasOpenDataIssue] bit NOT NULL,
        [CreatedAt] datetime2 NOT NULL,
        [UpdatedAt] datetime2 NULL,
        [LegacyId] int NULL,
        CONSTRAINT [PK_Series] PRIMARY KEY ([Id]),
        CONSTRAINT [CK_Series_Number] CHECK ([Number] >= 1),
        CONSTRAINT [FK_Series_Patients_PatientId] FOREIGN KEY ([PatientId]) REFERENCES [Patients] ([Id]) ON DELETE NO ACTION
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE TABLE [RolePermissions] (
        [RoleId] int NOT NULL,
        [Permission] varchar(60) NOT NULL,
        CONSTRAINT [PK_RolePermissions] PRIMARY KEY ([RoleId], [Permission]),
        CONSTRAINT [FK_RolePermissions_Roles_RoleId] FOREIGN KEY ([RoleId]) REFERENCES [Roles] ([Id]) ON DELETE CASCADE
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE TABLE [Users] (
        [Id] int NOT NULL IDENTITY,
        [FirstName] nvarchar(100) NOT NULL,
        [LastName] nvarchar(100) NOT NULL,
        [ExternalId] nvarchar(50) NULL,
        [RoleId] int NOT NULL,
        [IsActive] bit NOT NULL,
        [PreferredView] nvarchar(20) NULL,
        [CreatedAt] datetime2 NOT NULL,
        [UpdatedAt] datetime2 NULL,
        [LegacyKey] nvarchar(30) NULL,
        [UserName] nvarchar(256) NULL,
        [NormalizedUserName] nvarchar(256) NULL,
        [Email] nvarchar(256) NULL,
        [NormalizedEmail] nvarchar(256) NULL,
        [EmailConfirmed] bit NOT NULL,
        [PasswordHash] nvarchar(max) NULL,
        [SecurityStamp] nvarchar(max) NULL,
        [ConcurrencyStamp] nvarchar(max) NULL,
        [PhoneNumber] nvarchar(max) NULL,
        [PhoneNumberConfirmed] bit NOT NULL,
        [TwoFactorEnabled] bit NOT NULL,
        [LockoutEnd] datetimeoffset NULL,
        [LockoutEnabled] bit NOT NULL,
        [AccessFailedCount] int NOT NULL,
        CONSTRAINT [PK_Users] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_Users_Roles_RoleId] FOREIGN KEY ([RoleId]) REFERENCES [Roles] ([Id]) ON DELETE NO ACTION
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE TABLE [Courses] (
        [Id] int NOT NULL IDENTITY,
        [SeriesId] int NOT NULL,
        [Number] int NOT NULL,
        [LegacyCode] nvarchar(255) NULL,
        [SiteId] int NULL,
        [TechniqueId] int NULL,
        [MachineId] int NULL,
        [IsPlanned] bit NOT NULL,
        [IsVerified] bit NOT NULL,
        [IsActive] bit NOT NULL,
        [Note] nvarchar(max) NULL,
        [HasOpenDataIssue] bit NOT NULL,
        [CreatedAt] datetime2 NOT NULL,
        [UpdatedAt] datetime2 NULL,
        [LegacyId] int NULL,
        CONSTRAINT [PK_Courses] PRIMARY KEY ([Id]),
        CONSTRAINT [CK_Courses_Number] CHECK ([Number] >= 1),
        CONSTRAINT [FK_Courses_Machines_MachineId] FOREIGN KEY ([MachineId]) REFERENCES [Machines] ([Id]) ON DELETE NO ACTION,
        CONSTRAINT [FK_Courses_Series_SeriesId] FOREIGN KEY ([SeriesId]) REFERENCES [Series] ([Id]) ON DELETE NO ACTION,
        CONSTRAINT [FK_Courses_Sites_SiteId] FOREIGN KEY ([SiteId]) REFERENCES [Sites] ([Id]) ON DELETE NO ACTION,
        CONSTRAINT [FK_Courses_Techniques_TechniqueId] FOREIGN KEY ([TechniqueId]) REFERENCES [Techniques] ([Id]) ON DELETE NO ACTION
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE TABLE [AspNetUserClaims] (
        [Id] int NOT NULL IDENTITY,
        [UserId] int NOT NULL,
        [ClaimType] nvarchar(max) NULL,
        [ClaimValue] nvarchar(max) NULL,
        CONSTRAINT [PK_AspNetUserClaims] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_AspNetUserClaims_Users_UserId] FOREIGN KEY ([UserId]) REFERENCES [Users] ([Id]) ON DELETE CASCADE
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE TABLE [AspNetUserLogins] (
        [LoginProvider] nvarchar(450) NOT NULL,
        [ProviderKey] nvarchar(450) NOT NULL,
        [ProviderDisplayName] nvarchar(max) NULL,
        [UserId] int NOT NULL,
        CONSTRAINT [PK_AspNetUserLogins] PRIMARY KEY ([LoginProvider], [ProviderKey]),
        CONSTRAINT [FK_AspNetUserLogins_Users_UserId] FOREIGN KEY ([UserId]) REFERENCES [Users] ([Id]) ON DELETE CASCADE
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE TABLE [AspNetUserTokens] (
        [UserId] int NOT NULL,
        [LoginProvider] nvarchar(450) NOT NULL,
        [Name] nvarchar(450) NOT NULL,
        [Value] nvarchar(max) NULL,
        CONSTRAINT [PK_AspNetUserTokens] PRIMARY KEY ([UserId], [LoginProvider], [Name]),
        CONSTRAINT [FK_AspNetUserTokens_Users_UserId] FOREIGN KEY ([UserId]) REFERENCES [Users] ([Id]) ON DELETE CASCADE
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE TABLE [WorkflowStepStates] (
        [Id] int NOT NULL IDENTITY,
        [SeriesId] int NOT NULL,
        [CourseId] int NULL,
        [Step] nvarchar(40) NOT NULL,
        [Status] nvarchar(40) NOT NULL,
        [AssigneeUserId] int NULL,
        [DueDate] date NULL,
        [CompletedAt] datetime2 NULL,
        [CompletedByUserId] int NULL,
        [UpdatedAt] datetime2 NULL,
        CONSTRAINT [PK_WorkflowStepStates] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_WorkflowStepStates_Courses_CourseId] FOREIGN KEY ([CourseId]) REFERENCES [Courses] ([Id]) ON DELETE NO ACTION,
        CONSTRAINT [FK_WorkflowStepStates_Series_SeriesId] FOREIGN KEY ([SeriesId]) REFERENCES [Series] ([Id]) ON DELETE NO ACTION,
        CONSTRAINT [FK_WorkflowStepStates_Users_AssigneeUserId] FOREIGN KEY ([AssigneeUserId]) REFERENCES [Users] ([Id]) ON DELETE NO ACTION,
        CONSTRAINT [FK_WorkflowStepStates_Users_CompletedByUserId] FOREIGN KEY ([CompletedByUserId]) REFERENCES [Users] ([Id]) ON DELETE NO ACTION,
        CONSTRAINT [FK_WorkflowStepStates_WorkflowStepDefinitions_Step] FOREIGN KEY ([Step]) REFERENCES [WorkflowStepDefinitions] ([Step]) ON DELETE NO ACTION
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE INDEX [IX_AspNetUserClaims_UserId] ON [AspNetUserClaims] ([UserId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE INDEX [IX_AspNetUserLogins_UserId] ON [AspNetUserLogins] ([UserId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE INDEX [IX_Courses_MachineId] ON [Courses] ([MachineId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    EXEC(N'CREATE UNIQUE INDEX [IX_Courses_SeriesId_Number] ON [Courses] ([SeriesId], [Number]) WHERE [HasOpenDataIssue] = 0');
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE INDEX [IX_Courses_SiteId] ON [Courses] ([SiteId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE INDEX [IX_Courses_TechniqueId] ON [Courses] ([TechniqueId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE INDEX [IX_DataIssues_EntityType_EntityId] ON [DataIssues] ([EntityType], [EntityId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE INDEX [IX_DataIssues_Status] ON [DataIssues] ([Status]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE INDEX [IX_Events_EntityType_EntityId] ON [Events] ([EntityType], [EntityId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE INDEX [IX_Events_SeriesId_OccurredAt] ON [Events] ([SeriesId], [OccurredAt]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE INDEX [IX_IntakeRecords_BatchId] ON [IntakeRecords] ([BatchId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE UNIQUE INDEX [IX_IntakeRecords_IdempotencyKey] ON [IntakeRecords] ([IdempotencyKey]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE INDEX [IX_IntakeRecords_Status] ON [IntakeRecords] ([Status]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE INDEX [IX_OutboxMessages_SeriesId] ON [OutboxMessages] ([SeriesId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE INDEX [IX_OutboxMessages_Status_NextAttemptAt] ON [OutboxMessages] ([Status], [NextAttemptAt]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE UNIQUE INDEX [IX_Patients_BirthNumber] ON [Patients] ([BirthNumber]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE UNIQUE INDEX [IX_Roles_Name] ON [Roles] ([Name]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    EXEC(N'CREATE UNIQUE INDEX [IX_Series_PatientId_Number] ON [Series] ([PatientId], [Number]) WHERE [HasOpenDataIssue] = 0');
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE INDEX [IX_Series_StartDate] ON [Series] ([StartDate]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE INDEX [EmailIndex] ON [Users] ([NormalizedEmail]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    EXEC(N'CREATE UNIQUE INDEX [IX_Users_LegacyKey] ON [Users] ([LegacyKey]) WHERE [LegacyKey] IS NOT NULL');
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE INDEX [IX_Users_RoleId] ON [Users] ([RoleId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    EXEC(N'CREATE UNIQUE INDEX [UserNameIndex] ON [Users] ([NormalizedUserName]) WHERE [NormalizedUserName] IS NOT NULL');
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE INDEX [IX_WorkflowStepStates_AssigneeUserId_Status] ON [WorkflowStepStates] ([AssigneeUserId], [Status]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE INDEX [IX_WorkflowStepStates_CompletedByUserId] ON [WorkflowStepStates] ([CompletedByUserId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE INDEX [IX_WorkflowStepStates_CourseId] ON [WorkflowStepStates] ([CourseId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE INDEX [IX_WorkflowStepStates_SeriesId_Step_CourseId] ON [WorkflowStepStates] ([SeriesId], [Step], [CourseId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    CREATE INDEX [IX_WorkflowStepStates_Step] ON [WorkflowStepStates] ([Step]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128101459_Initial'
)
BEGIN
    INSERT INTO [__EFMigrationsHistory] ([MigrationId], [ProductVersion])
    VALUES (N'20261128101459_Initial', N'10.0.15');
END;

COMMIT;
GO

BEGIN TRANSACTION;
IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128125124_InAppNotifications'
)
BEGIN
    CREATE TABLE [Notifications] (
        [Id] bigint NOT NULL IDENTITY,
        [UserId] int NOT NULL,
        [Type] varchar(40) NOT NULL,
        [Title] nvarchar(200) NOT NULL,
        [Body] nvarchar(1000) NOT NULL,
        [SeriesId] int NULL,
        [StepStateId] int NULL,
        [EventId] bigint NULL,
        [DedupeKey] varchar(120) NOT NULL,
        [CreatedAt] datetime2 NOT NULL,
        [ReadAt] datetime2 NULL,
        CONSTRAINT [PK_Notifications] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_Notifications_Users_UserId] FOREIGN KEY ([UserId]) REFERENCES [Users] ([Id]) ON DELETE CASCADE
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128125124_InAppNotifications'
)
BEGIN
    CREATE INDEX [IX_Notifications_DedupeKey] ON [Notifications] ([DedupeKey]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128125124_InAppNotifications'
)
BEGIN
    CREATE INDEX [IX_Notifications_UserId_ReadAt_Id] ON [Notifications] ([UserId], [ReadAt], [Id]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128125124_InAppNotifications'
)
BEGIN
    INSERT INTO [__EFMigrationsHistory] ([MigrationId], [ProductVersion])
    VALUES (N'20261128125124_InAppNotifications', N'10.0.15');
END;

COMMIT;
GO

BEGIN TRANSACTION;
IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128131431_NotificationChannelPreference'
)
BEGIN
    ALTER TABLE [Users] ADD [NotificationChannel] nvarchar(20) NOT NULL DEFAULT N'Both';
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128131431_NotificationChannelPreference'
)
BEGIN
    INSERT INTO [__EFMigrationsHistory] ([MigrationId], [ProductVersion])
    VALUES (N'20261128131431_NotificationChannelPreference', N'10.0.15');
END;

COMMIT;
GO

BEGIN TRANSACTION;
IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128164101_IntakeBatchUpload'
)
BEGIN
    ALTER TABLE [IntakeBatches] ADD [Source] nvarchar(40) NOT NULL DEFAULT N'CsvFolder';
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128164101_IntakeBatchUpload'
)
BEGIN
    ALTER TABLE [IntakeBatches] ADD [UploadedByUserId] int NULL;
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128164101_IntakeBatchUpload'
)
BEGIN
    CREATE INDEX [IX_IntakeBatches_UploadedByUserId] ON [IntakeBatches] ([UploadedByUserId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128164101_IntakeBatchUpload'
)
BEGIN
    ALTER TABLE [IntakeBatches] ADD CONSTRAINT [FK_IntakeBatches_Users_UploadedByUserId] FOREIGN KEY ([UploadedByUserId]) REFERENCES [Users] ([Id]) ON DELETE NO ACTION;
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261128164101_IntakeBatchUpload'
)
BEGIN
    INSERT INTO [__EFMigrationsHistory] ([MigrationId], [ProductVersion])
    VALUES (N'20261128164101_IntakeBatchUpload', N'10.0.15');
END;

COMMIT;
GO

BEGIN TRANSACTION;
IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130122042_SoftDeletePatientsAndFilteredIndexes'
)
BEGIN
    DROP INDEX [IX_Series_PatientId_Number] ON [Series];
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130122042_SoftDeletePatientsAndFilteredIndexes'
)
BEGIN
    DROP INDEX [IX_Patients_BirthNumber] ON [Patients];
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130122042_SoftDeletePatientsAndFilteredIndexes'
)
BEGIN
    ALTER TABLE [Patients] ADD [IsDeleted] bit NOT NULL DEFAULT CAST(0 AS bit);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130122042_SoftDeletePatientsAndFilteredIndexes'
)
BEGIN
    EXEC(N'CREATE UNIQUE INDEX [IX_Series_PatientId_Number] ON [Series] ([PatientId], [Number]) WHERE [HasOpenDataIssue] = 0 AND [IsDeleted] = 0');
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130122042_SoftDeletePatientsAndFilteredIndexes'
)
BEGIN
    EXEC(N'CREATE UNIQUE INDEX [IX_Patients_BirthNumber] ON [Patients] ([BirthNumber]) WHERE [IsDeleted] = 0');
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130122042_SoftDeletePatientsAndFilteredIndexes'
)
BEGIN
    INSERT INTO [__EFMigrationsHistory] ([MigrationId], [ProductVersion])
    VALUES (N'20261130122042_SoftDeletePatientsAndFilteredIndexes', N'10.0.15');
END;

COMMIT;
GO

BEGIN TRANSACTION;
IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130124251_UserMustChangePassword'
)
BEGIN
    ALTER TABLE [Users] ADD [MustChangePassword] bit NOT NULL DEFAULT CAST(0 AS bit);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130124251_UserMustChangePassword'
)
BEGIN
    INSERT INTO [__EFMigrationsHistory] ([MigrationId], [ProductVersion])
    VALUES (N'20261130124251_UserMustChangePassword', N'10.0.15');
END;

COMMIT;
GO

BEGIN TRANSACTION;
IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130131852_RowVersionConcurrency'
)
BEGIN
    ALTER TABLE [WorkflowStepStates] ADD [RowVersion] rowversion NOT NULL;
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130131852_RowVersionConcurrency'
)
BEGIN
    ALTER TABLE [Series] ADD [RowVersion] rowversion NOT NULL;
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130131852_RowVersionConcurrency'
)
BEGIN
    ALTER TABLE [Patients] ADD [RowVersion] rowversion NOT NULL;
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130131852_RowVersionConcurrency'
)
BEGIN
    ALTER TABLE [Courses] ADD [RowVersion] rowversion NOT NULL;
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130131852_RowVersionConcurrency'
)
BEGIN
    INSERT INTO [__EFMigrationsHistory] ([MigrationId], [ProductVersion])
    VALUES (N'20261130131852_RowVersionConcurrency', N'10.0.15');
END;

COMMIT;
GO

BEGIN TRANSACTION;
IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130172018_PilotSync'
)
BEGIN
    DROP INDEX [IX_Courses_SeriesId_Number] ON [Courses];
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130172018_PilotSync'
)
BEGIN
    CREATE TABLE [PilotSyncRuns] (
        [Id] int NOT NULL IDENTITY,
        [StartedAt] datetime2 NOT NULL,
        [FinishedAt] datetime2 NOT NULL,
        [SourceHash] varchar(64) NOT NULL,
        [SeriesRead] int NOT NULL,
        [CoursesRead] int NOT NULL,
        [Created] int NOT NULL,
        [Updated] int NOT NULL,
        [Deleted] int NOT NULL,
        [Issues] int NOT NULL,
        CONSTRAINT [PK_PilotSyncRuns] PRIMARY KEY ([Id])
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130172018_PilotSync'
)
BEGIN
    EXEC(N'CREATE UNIQUE INDEX [IX_Courses_SeriesId_Number] ON [Courses] ([SeriesId], [Number]) WHERE [HasOpenDataIssue] = 0 AND [IsActive] = 1');
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130172018_PilotSync'
)
BEGIN
    INSERT INTO [__EFMigrationsHistory] ([MigrationId], [ProductVersion])
    VALUES (N'20261130172018_PilotSync', N'10.0.15');
END;

COMMIT;
GO

