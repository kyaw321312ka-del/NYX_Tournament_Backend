INSERT INTO `categories` (`category_code`, `category_name`, `pairing_type`)
SELECT 'OD', 'Open Doubles', 'doubles'
WHERE NOT EXISTS (
    SELECT 1
    FROM `categories`
    WHERE `category_code` = 'OD'
       OR `category_name` = 'Open Doubles'
);
