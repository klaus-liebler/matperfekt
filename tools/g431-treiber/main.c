/*
 * MatPerfekt G431-Treiberhelfer: bindet einmalig den Windows-Treiber WinUSB an den USB-DFU-Bootloader im ROM
 * des STM32G431 (USB-Kennung 0483:DF11). Danach kann MatPerfekt die Firmware im Browser (WebUSB, Chrome/Edge)
 * aufspielen. Unter Linux und macOS ist das nicht nötig.
 *
 * Ablauf: Gerät suchen (bis 60 s, Board dafür mit BOOT0 + NRST in den Bootloader schalten); hat es schon WinUSB,
 * ist nichts zu tun; sonst eine inf für WinUSB erzeugen, mit einem selbst erzeugten Zertifikat signieren und
 * installieren (libwdi, LGPL-3). Ersetzt den Treiber nur für 0483:DF11, keine anderen Geräte.
 *
 * Copyright (c) 2026 MatPerfekt. Lizenz: LGPL-3.0-or-later wie libwdi (THIRD-PARTY.md).
 */
#include <windows.h>
#include <stdio.h>
#include <string.h>
#include "libwdi.h"

#define VID 0x0483
#define PID 0xDF11

static void pause_exit(int code)
{
	printf("\nTaste drücken zum Beenden …");
	(void)getchar();
	exit(code);
}

/* Gerät 0483:DF11 in der Liste, sonst NULL. all: auch Geräte, die schon einen Treiber haben */
static struct wdi_device_info* find(struct wdi_device_info* list)
{
	for (struct wdi_device_info* d = list; d != NULL; d = d->next)
		if (d->vid == VID && d->pid == PID && !d->is_composite)
			return d;
	return NULL;
}

int main(int argc, char** argv)
{
	struct wdi_options_create_list ocl = { 0 };
	struct wdi_options_prepare_driver opd = { 0 };
	struct wdi_options_install_driver oid = { 0 };
	struct wdi_device_info *list = NULL, *dev = NULL;
	char path[MAX_PATH];
	const char* inf = "stm32-dfu-winusb.inf";
	int r, quiet = argc > 1 && strcmp(argv[1], "--quiet") == 0;

	SetConsoleOutputCP(CP_UTF8);
	printf("MatPerfekt G431-Treiberhelfer\n");
	printf("Bindet WinUSB an den Bootloader des STM32G431 (0483:DF11), damit MatPerfekt im Browser flashen kann.\n\n");

	ocl.list_all = TRUE;
	ocl.list_hubs = FALSE;
	ocl.trim_whitespaces = TRUE;
	for (int i = 0; i < 60 && dev == NULL; i++) {
		if (list != NULL) { wdi_destroy_list(list); list = NULL; }
		if (wdi_create_list(&list, &ocl) == WDI_SUCCESS)
			dev = find(list);
		if (dev == NULL) {
			if (i == 0)
				printf("Warte auf den Bootloader: Board per USB anschließen, BOOT0 halten, NRST kurz drücken, BOOT0 loslassen …\n");
			Sleep(1000);
		}
	}
	if (dev == NULL) {
		printf("\nKein Gerät 0483:DF11 gefunden. Ist das Board im Bootloader (BOOT0 + NRST)?\n");
		if (!quiet) pause_exit(2);
		return 2;
	}
	printf("Gefunden: %s, Treiber: %s\n", dev->desc ? dev->desc : "(ohne Namen)", dev->driver ? dev->driver : "(keiner)");
	if (dev->driver != NULL && _stricmp(dev->driver, "WinUSB") == 0) {
		printf("\nWinUSB ist schon installiert. Nichts zu tun: In MatPerfekt Gerät ▸ Firmware installieren wählen.\n");
		wdi_destroy_list(list);
		if (!quiet) pause_exit(0);
		return 0;
	}

	GetTempPathA(MAX_PATH, path);
	strncat_s(path, sizeof(path), "matperfekt-g431-treiber", _TRUNCATE);
	opd.driver_type = WDI_WINUSB;
	opd.vendor_name = "STMicroelectronics";
	opd.cert_subject = "CN=MatPerfekt STM32 DFU (libwdi)";
	dev->desc = "STM32 Bootloader (MatPerfekt, WinUSB)";
	printf("Erzeuge den Treiber in %s …\n", path);
	r = wdi_prepare_driver(dev, path, inf, &opd);
	if (r != WDI_SUCCESS) {
		printf("\nFehler beim Erzeugen: %s\n", wdi_strerror(r));
		wdi_destroy_list(list);
		if (!quiet) pause_exit(3);
		return 3;
	}
	printf("Installiere WinUSB (Windows fragt nach Administratorrechten) …\n");
	oid.pending_install_timeout = 120000;
	r = wdi_install_driver(dev, path, inf, &oid);
	wdi_destroy_list(list);
	if (r != WDI_SUCCESS) {
		printf("\nFehler beim Installieren: %s\n", wdi_strerror(r));
		if (!quiet) pause_exit(4);
		return 4;
	}
	printf("\nFertig. In MatPerfekt Gerät ▸ Firmware installieren wählen und „STM32 BOOTLOADER“ auswählen.\n");
	if (!quiet) pause_exit(0);
	return 0;
}
