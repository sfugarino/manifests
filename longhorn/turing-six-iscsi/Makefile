# Out-of-tree build of the iSCSI initiator modules for the Jetson kernel (they are not enabled in it).
# Sources: drivers/scsi from Linux v6.8.12; headers come from the installed kernel headers.
obj-m += scsi_transport_iscsi.o libiscsi.o libiscsi_tcp.o iscsi_tcp.o
KDIR ?= /lib/modules/$(shell uname -r)/build
all:
	$(MAKE) -C $(KDIR) M=$(CURDIR) modules
clean:
	$(MAKE) -C $(KDIR) M=$(CURDIR) clean
