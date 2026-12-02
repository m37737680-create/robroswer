#ifndef RATHENA_PCRE2_COMPAT_H
#define RATHENA_PCRE2_COMPAT_H

#define PCRE2_CODE_UNIT_WIDTH 8
#include <pcre2.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct pcre {
	pcre2_code* code;
} pcre;

typedef struct pcre_extra {
	int unused;
} pcre_extra;

#define PCRE_CASELESS PCRE2_CASELESS

pcre* pcre_compile(const char* pattern, int options, const char** error, int* error_offset, const unsigned char* tables);
pcre_extra* pcre_study(const pcre* code, int options, const char** error);
int pcre_exec(const pcre* code, const pcre_extra* extra, const char* subject, int length, int start_offset, int options, int* offsets, int offset_count);
int pcre_copy_substring(const char* subject, const int* offsets, int count, int string_number, char* buffer, int buffer_length);
void pcre_free(void* code);

#ifdef __cplusplus
}
#endif

#endif
