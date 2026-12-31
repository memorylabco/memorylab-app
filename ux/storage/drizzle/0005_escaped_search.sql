UPDATE `content` SET `front_lower` = NULL WHERE instr(`content_lower` || coalesce(`front_lower`, '') || coalesce(`back_lower`, '') || coalesce(`cloze_lower`, ''), '\') > 0;
